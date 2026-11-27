import assert from 'node:assert/strict';
import { IncomingMessage, ServerResponse } from 'node:http';
import { PassThrough } from 'node:stream';
import test, { after, before, beforeEach } from 'node:test';
import type {
  PolylinePoint,
  RoadSegment,
  TelemetryInput,
  TelemetryUpdateResponse,
} from '../../src/types/tollEngine.ts';
import {
  densifyPolyline,
  movePointMeters,
  polylineLengthKm,
  samplePolylineAtFraction,
} from '../engine/geo.ts';
import { verifySignedTollEvent } from '../engine/paymentService.ts';
import { createTollServerApp } from '../index.ts';

let appCtx: ReturnType<typeof createTollServerApp>;

const CORRIDOR_ID = 'maduravoyal-bypass-60km';

async function apiJson<T>(method: string, path: string, body?: unknown): Promise<T> {
  const payload = body !== undefined ? JSON.stringify(body) : '';
  const socket = new PassThrough() as unknown as import('node:net').Socket;
  Object.assign(socket, { remoteAddress: '127.0.0.1' });

  const req = new IncomingMessage(socket);
  req.method = method;
  req.url = path;
  req.headers = payload
    ? { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(payload)) }
    : {};

  if (payload) {
    req.push(payload);
  }
  req.push(null);

  const res = new ServerResponse(req);
  const chunks: Buffer[] = [];
  res.assignSocket(socket);
  socket.on('data', (chunk: Buffer) => chunks.push(chunk));

  return new Promise<T>((resolve, reject) => {
    res.on('finish', () => {
      const rawHttp = Buffer.concat(chunks).toString('utf8');
      const headerSep = rawHttp.indexOf('\r\n\r\n');
      const jsonText = headerSep >= 0 ? rawHttp.slice(headerSep + 4) : rawHttp;
      if (res.statusCode >= 400) {
        reject(new Error(`HTTP ${res.statusCode} ${method} ${path}: ${jsonText}`));
        return;
      }
      try {
        resolve(JSON.parse(jsonText) as T);
      } catch (err) {
        reject(new Error(`JSON parse failed (${method} ${path}): ${rawHttp} | ${String(err)}`));
      }
    });

    appCtx.app(req as never, res as never, (err?: unknown) => {
      if (err) reject(err);
      else reject(new Error(`Unhandled route: ${method} ${path}`));
    });
  });
}

function sendTelemetry(
  input: Omit<TelemetryInput, 'corridor_id'> & {
    corridor_id?: string;
    autoSettleOnEndpoint?: boolean;
    simulatePaymentFailure?: boolean;
  }
): Promise<TelemetryUpdateResponse> {
  return apiJson<TelemetryUpdateResponse>('POST', '/api/telemetry/update', {
    corridor_id: CORRIDOR_ID,
    ...input,
  });
}

function getSegmentsById(): Map<string, RoadSegment> {
  const list = appCtx.store.listRoadSegments(CORRIDOR_ID);
  return new Map(list.map((s) => [s.segment_id, s]));
}

/**
 * Generates sample points along a specific segment from fraction `fromFrac` to `toFrac`.
 */
function buildSegmentTrace(
  seg: RoadSegment,
  steps: number,
  speedKmh: number,
  startTimeMs: number,
  fromFrac = 0,
  toFrac = 1,
  options?: { lateralOffsetMeters?: number; accuracyM?: number; yawRateDps?: number }
): Array<{
  lat: number;
  lng: number;
  heading_deg: number;
  speed_kmh: number;
  accuracy_m: number;
  timestamp_ms: number;
  imu_yaw_rate_dps: number;
}> {
  const dense = densifyPolyline(seg.polyline, 0.35);
  const segDistKm = polylineLengthKm(dense) * Math.abs(toFrac - fromFrac);
  const stepDistKm = segDistKm / Math.max(1, steps);
  const stepMs = Math.max(1000, Math.round((stepDistKm / Math.max(5, speedKmh)) * 3_600_000));
  const points = [];
  for (let i = 0; i <= steps; i++) {
    const f = fromFrac + (i / steps) * (toFrac - fromFrac);
    const sampled = samplePolylineAtFraction(dense, f);
    let pt: PolylinePoint = sampled.point;
    if (options?.lateralOffsetMeters) {
      pt = movePointMeters(pt, (sampled.headingDeg + 90) % 360, options.lateralOffsetMeters);
    }
    points.push({
      lat: pt.lat,
      lng: pt.lng,
      heading_deg: sampled.headingDeg,
      speed_kmh: speedKmh,
      accuracy_m: options?.accuracyM ?? 3.0,
      timestamp_ms: startTimeMs + i * stepMs,
      imu_yaw_rate_dps: options?.yawRateDps ?? 0.5,
    });
  }
  return points;
}

async function replayTrace(
  sessionId: string,
  vehicleId: string,
  points: ReturnType<typeof buildSegmentTrace>,
  extra?: Partial<TelemetryInput> & { autoSettleOnEndpoint?: boolean }
): Promise<TelemetryUpdateResponse> {
  let last!: TelemetryUpdateResponse;
  for (const pt of points) {
    last = await sendTelemetry({
      session_id: sessionId,
      vehicle_id: vehicleId,
      ...pt,
      ...extra,
    });
  }
  return last;
}

before(async () => {
  appCtx = createTollServerApp({ dbPath: ':memory:' });
});

beforeEach(async () => {
  appCtx.store.clearRuntimeTables();
  // Ensure corridor is active & ₹2/km
  await apiJson('PATCH', `/api/corridors/${CORRIDOR_ID}`, {
    active: true,
    tariff_per_km_inr: 2.0,
    virtual_endpoint_chainage_km: 60.0,
  });
});

after(async () => {
  appCtx.store.close();
});

test('01. Enter Red Hills bypass on tollable segment activates TOLL_TRACKING_ACTIVE', async () => {
  const segs = getSegmentsById();
  const hwy1 = segs.get('seg_mv_hwy_1')!;
  const pts = buildSegmentTrace(hwy1, 4, 82, 1_700_000_000_000, 0, 0.05);

  const res = await replayTrace('sess_01', 'VH-TN-01', pts);
  assert.equal(res.match.classification, 'TOLLABLE_HIGHWAY');
  assert.equal(res.session.state, 'TOLL_TRACKING_ACTIVE');
  assert.equal(res.session.toll_tracking_active, true);
  assert.ok(res.session.tollable_distance_km > 0.4 && res.session.tollable_distance_km < 1.0);
});

test('02. Drive 10 km on Maduravoyal bypass accumulates ~10.00 km and ~₹20.00 toll', async () => {
  const segs = getSegmentsById();
  const hwy1 = segs.get('seg_mv_hwy_1')!; // 0..15 km
  const pts = buildSegmentTrace(hwy1, 20, 88, 1_700_000_000_000, 0, 10 / 15);

  const res = await replayTrace('sess_02', 'VH-TN-02', pts);
  assert.equal(res.session.state, 'TOLL_TRACKING_ACTIVE');
  assert.ok(Math.abs(res.session.tollable_distance_km - 10.0) < 0.2, `Got ${res.session.tollable_distance_km}`);
  assert.ok(Math.abs(res.session.calculated_toll_inr - 20.0) < 0.5, `Got ₹${res.session.calculated_toll_inr}`);
});

test('03. Drive full 60 km corridor accumulates verified ~60.00 km and ₹120.00', async () => {
  const segs = getSegmentsById();
  let t = 1_700_000_000_000;
  let last!: TelemetryUpdateResponse;
  for (const id of ['seg_mv_hwy_1', 'seg_mv_hwy_2a', 'seg_mv_hwy_2b', 'seg_mv_hwy_3', 'seg_mv_hwy_4a', 'seg_mv_hwy_4b']) {
    const pts = buildSegmentTrace(segs.get(id)!, 12, 90, t, 0, 1);
    t = pts[pts.length - 1].timestamp_ms + 1000;
    last = await replayTrace('sess_03', 'VH-TN-03', pts);
  }
  assert.ok(Math.abs(last.session.tollable_distance_km - 60.0) < 0.35, `Got ${last.session.tollable_distance_km}`);
  assert.ok(Math.abs((last.session.final_toll_inr ?? last.session.calculated_toll_inr) - 120.0) < 0.75);
});

test('04. Exit onto parallel service road transitions to POSSIBLE_HIGHWAY_EXIT then NON_TOLLABLE_ROAD', async () => {
  const segs = getSegmentsById();
  let pts = buildSegmentTrace(segs.get('seg_mv_hwy_1')!, 10, 85, 1_700_000_000_000, 0.5, 1);
  await replayTrace('sess_04', 'VH-TN-04', pts);

  // Take exit ramp at km 15
  const exitPts = buildSegmentTrace(segs.get('seg_mv_exit_15')!, 3, 42, pts[pts.length - 1].timestamp_ms + 2000, 0.25, 1, {
    yawRateDps: 14,
  });
  const afterRamp = await replayTrace('sess_04', 'VH-TN-04', exitPts);
  assert.equal(afterRamp.session.toll_tracking_active, false);
  assert.ok(
    afterRamp.session.state === 'POSSIBLE_HIGHWAY_EXIT' || afterRamp.session.state === 'NON_TOLLABLE_ROAD'
  );

  // Continue on parallel service road
  const svcPts = buildSegmentTrace(
    segs.get('seg_mv_svc_2a')!,
    4,
    38,
    exitPts[exitPts.length - 1].timestamp_ms + 2000,
    0.05,
    0.3
  );
  const afterSvc = await replayTrace('sess_04', 'VH-TN-04', svcPts);
  assert.equal(afterSvc.session.matched_classification, 'SERVICE_ROAD');
  assert.equal(afterSvc.session.state, 'NON_TOLLABLE_ROAD');
  assert.equal(afterSvc.session.toll_tracking_active, false);
});

test('05. Continue driving 5 km on service road adds ZERO tollable distance', async () => {
  const segs = getSegmentsById();
  const pts = buildSegmentTrace(segs.get('seg_mv_hwy_1')!, 10, 85, 1_700_000_000_000, 0.3, 1);
  const at15 = await replayTrace('sess_05', 'VH-TN-05', pts);
  const frozenTollKm = at15.session.tollable_distance_km;

  const exitPts = buildSegmentTrace(
    segs.get('seg_mv_exit_15')!,
    3,
    42,
    pts[pts.length - 1].timestamp_ms + 2000,
    0.2,
    1,
    { yawRateDps: 15 }
  );
  await replayTrace('sess_05', 'VH-TN-05', exitPts);

  const svcPts = buildSegmentTrace(
    segs.get('seg_mv_svc_2a')!,
    12,
    40,
    exitPts[exitPts.length - 1].timestamp_ms + 2000,
    0.05,
    0.85 // ~5.6 km along service road
  );
  const after5km = await replayTrace('sess_05', 'VH-TN-05', svcPts);

  assert.equal(after5km.session.tollable_distance_km, frozenTollKm);
  assert.ok(after5km.session.non_tollable_distance_km >= 5.0, `Got ${after5km.session.non_tollable_distance_km}`);
});

test('06. Drive another 20 km on residential/local road adds ZERO tollable distance', async () => {
  const segs = getSegmentsById();
  // Highway up to 42 km
  let t = 1_700_000_000_000;
  let last!: TelemetryUpdateResponse;
  for (const id of ['seg_mv_hwy_1', 'seg_mv_hwy_2a', 'seg_mv_hwy_2b', 'seg_mv_hwy_3']) {
    const pts = buildSegmentTrace(segs.get(id)!, 10, 88, t, 0, 1);
    t = pts[pts.length - 1].timestamp_ms + 1500;
    last = await replayTrace('sess_06', 'VH-TN-06', pts);
  }
  const tollAt42 = last.session.tollable_distance_km;

  const exit42 = buildSegmentTrace(segs.get('seg_mv_exit_42')!, 3, 40, t + 1500, 0.2, 1, { yawRateDps: 14 });
  await replayTrace('sess_06', 'VH-TN-06', exit42);
  t = exit42[exit42.length - 1].timestamp_ms + 1500;

  const localPts = buildSegmentTrace(segs.get('seg_mv_local_42')!, 10, 38, t, 0.02, 1);
  await replayTrace('sess_06', 'VH-TN-06', localPts);
  t = localPts[localPts.length - 1].timestamp_ms + 1500;

  const resPts = buildSegmentTrace(segs.get('seg_mv_res_42')!, 20, 32, t, 0.02, 1);
  const after20kmRes = await replayTrace('sess_06', 'VH-TN-06', resPts);

  assert.equal(after20kmRes.session.tollable_distance_km, tollAt42);
  assert.ok(after20kmRes.session.non_tollable_distance_km >= 24.0, `Got ${after20kmRes.session.non_tollable_distance_km}`);
  assert.equal(after20kmRes.session.matched_classification, 'RESIDENTIAL_ROAD');
});

test('07. Re-enter highway via entry ramp resumes tracking cleanly without charging off-highway gap', async () => {
  const segs = getSegmentsById();
  let t = 1_700_000_000_000;
  const h1 = buildSegmentTrace(segs.get('seg_mv_hwy_1')!, 10, 86, t, 0.5, 1); // ~7.5 km
  const r1 = await replayTrace('sess_07', 'VH-TN-07', h1);
  const kmBeforeExit = r1.session.tollable_distance_km;

  const ex = buildSegmentTrace(segs.get('seg_mv_exit_15')!, 3, 42, h1[h1.length - 1].timestamp_ms + 1500, 0.25, 1, { yawRateDps: 14 });
  await replayTrace('sess_07', 'VH-TN-07', ex);

  const svc = buildSegmentTrace(segs.get('seg_mv_svc_2a')!, 10, 40, ex[ex.length - 1].timestamp_ms + 1500, 0.05, 0.95);
  const onSvc = await replayTrace('sess_07', 'VH-TN-07', svc);
  assert.equal(onSvc.session.tollable_distance_km, kmBeforeExit);

  const re = buildSegmentTrace(segs.get('seg_mv_reentry_22')!, 3, 52, svc[svc.length - 1].timestamp_ms + 1500, 0.1, 0.95, { yawRateDps: 12 });
  const onRamp = await replayTrace('sess_07', 'VH-TN-07', re);
  assert.equal(onRamp.session.tollable_distance_km, kmBeforeExit);
  assert.equal(onRamp.session.state, 'APPROACHING_TOLLABLE_ROAD');

  const h2b = buildSegmentTrace(segs.get('seg_mv_hwy_2b')!, 10, 90, re[re.length - 1].timestamp_ms + 1500, 0.02, 1);
  const resumed = await replayTrace('sess_07', 'VH-TN-07', h2b);
  assert.equal(resumed.session.state, 'TOLL_TRACKING_ACTIVE');
  assert.ok(Math.abs(resumed.session.tollable_distance_km - (kmBeforeExit + 7.84)) < 0.45);
});

test('08. Drive only on parallel service road from start accumulates 0 tollable km and ₹0 toll', async () => {
  const segs = getSegmentsById();
  let t = 1_700_000_000_000;
  let last!: TelemetryUpdateResponse;
  for (const id of ['seg_mv_svc_1', 'seg_mv_svc_2a', 'seg_mv_svc_2b']) {
    const pts = buildSegmentTrace(segs.get(id)!, 10, 40, t, 0, 1);
    t = pts[pts.length - 1].timestamp_ms + 1500;
    last = await replayTrace('sess_08', 'VH-TN-08', pts);
  }
  assert.equal(last.session.tollable_distance_km, 0);
  assert.equal(last.session.calculated_toll_inr, 0);
  assert.equal(last.session.state, 'NON_TOLLABLE_ROAD');
  assert.ok(last.session.non_tollable_distance_km > 25);
});

test('09. Parallel GPS drift closer to service road stays matched to TOLLABLE_HIGHWAY via continuity', async () => {
  const segs = getSegmentsById();
  const hwy1 = segs.get('seg_mv_hwy_1')!;
  const cleanPts = buildSegmentTrace(hwy1, 8, 92, 1_700_000_000_000, 0.1, 0.4);
  await replayTrace('sess_09', 'VH-TN-09', cleanPts);

  // Inject noisy GPS points shifted +11.5m laterally (11.5m from highway vs only 6.5m from +18m service road!),
  // while keeping highway heading, speed 90 km/h, and near-zero IMU yaw rate
  const noisyPts = buildSegmentTrace(
    hwy1,
    4,
    90,
    cleanPts[cleanPts.length - 1].timestamp_ms + 2000,
    0.42,
    0.55,
    { lateralOffsetMeters: 11.5, accuracyM: 7.5, yawRateDps: 0.4 }
  );
  const res = await replayTrace('sess_09', 'VH-TN-09', noisyPts);
  assert.equal(res.match.matched_segment?.segment_id, 'seg_mv_hwy_1');
  assert.equal(res.session.state, 'TOLL_TRACKING_ACTIVE');
});

test('10. Sudden implausible GPS teleport jump is rejected and logged in security events', async () => {
  const segs = getSegmentsById();
  const hwy1 = segs.get('seg_mv_hwy_1')!;
  const pts = buildSegmentTrace(hwy1, 6, 86, 1_700_000_000_000, 0.05, 0.2);
  const beforeJump = await replayTrace('sess_10', 'VH-TN-10', pts);

  // Sudden jump 6 km forward in 2 seconds (>10,000 km/h implied)
  const hwy2b = segs.get('seg_mv_hwy_2b')!;
  const jumpPt = samplePolylineAtFraction(hwy2b.polyline, 0.5);
  const jumpRes = await sendTelemetry({
    session_id: 'sess_10',
    vehicle_id: 'VH-TN-10',
    lat: jumpPt.point.lat,
    lng: jumpPt.point.lng,
    heading_deg: jumpPt.headingDeg,
    speed_kmh: 85,
    accuracy_m: 4,
    timestamp_ms: pts[pts.length - 1].timestamp_ms + 2000,
  });

  assert.equal(jumpRes.rejected_jump, true);
  assert.equal(jumpRes.session.tollable_distance_km, beforeJump.session.tollable_distance_km);
  const sec = appCtx.store.listSecurityEvents('sess_10');
  assert.ok(sec.some((e) => e.event_code === 'GNSS_JUMP_REJECTED'));
});

test('11. Cross Maduravoyal bypass on perpendicular FLYOVER (layer_level=1) triggers 0 toll', async () => {
  const segs = getSegmentsById();
  const flyover = segs.get('seg_mv_flyover_12')!;
  const pts = buildSegmentTrace(flyover, 12, 55, 1_700_000_000_000, 0, 1);
  const res = await replayTrace('sess_11', 'VH-TN-11', pts);

  assert.equal(res.match.classification, 'FLYOVER');
  assert.equal(res.session.tollable_distance_km, 0);
  assert.equal(res.session.toll_tracking_active, false);
  assert.equal(res.session.calculated_toll_inr, 0);
});

test('12. Brief GNSS loss (<= 15s) holds pending delta and reconciles cleanly on highway recovery', async () => {
  const segs = getSegmentsById();
  const hwy1 = segs.get('seg_mv_hwy_1')!;
  const pre = buildSegmentTrace(hwy1, 8, 90, 1_700_000_000_000, 0.05, 0.3);
  const preRes = await replayTrace('sess_12', 'VH-TN-12', pre);
  const t0 = pre[pre.length - 1].timestamp_ms;

  // 8s GNSS degradation (accuracy 55m, 2 satellites)
  const occludedPt = samplePolylineAtFraction(densifyPolyline(hwy1.polyline, 0.3), 0.313);
  const midRes = await sendTelemetry({
    session_id: 'sess_12',
    vehicle_id: 'VH-TN-12',
    lat: occludedPt.point.lat,
    lng: occludedPt.point.lng,
    heading_deg: occludedPt.headingDeg,
    speed_kmh: 90,
    accuracy_m: 55,
    gnss_satellites: 2,
    timestamp_ms: t0 + 8_000,
  });
  assert.equal(midRes.session.state, 'TEMPORARY_POSITION_UNCERTAIN');
  assert.ok(midRes.session.pending_uncertain_distance_km > 0);

  // Clean recovery on highway at t0 + 12s
  const recPt = samplePolylineAtFraction(densifyPolyline(hwy1.polyline, 0.3), 0.322);
  const recRes = await sendTelemetry({
    session_id: 'sess_12',
    vehicle_id: 'VH-TN-12',
    lat: recPt.point.lat,
    lng: recPt.point.lng,
    heading_deg: recPt.headingDeg,
    speed_kmh: 90,
    accuracy_m: 3.0,
    gnss_satellites: 14,
    timestamp_ms: t0 + 12_000,
  });
  assert.equal(recRes.session.state, 'TOLL_TRACKING_ACTIVE');
  assert.equal(recRes.session.pending_uncertain_distance_km, 0);
  assert.ok(recRes.session.tollable_distance_km > preRes.session.tollable_distance_km);
});

test('13. Extended GNSS loss (> 45s) discards unsupported outage distance and logs security audit', async () => {
  const segs = getSegmentsById();
  const hwy1 = segs.get('seg_mv_hwy_1')!;
  const pre = buildSegmentTrace(hwy1, 6, 90, 1_700_000_000_000, 0.05, 0.25);
  const preRes = await replayTrace('sess_13', 'VH-TN-13', pre);
  const t0 = pre[pre.length - 1].timestamp_ms;

  const pLoss1 = samplePolylineAtFraction(densifyPolyline(hwy1.polyline, 0.3), 0.26);
  await sendTelemetry({
    session_id: 'sess_13',
    vehicle_id: 'VH-TN-13',
    lat: pLoss1.point.lat,
    lng: pLoss1.point.lng,
    heading_deg: pLoss1.headingDeg,
    speed_kmh: 90,
    accuracy_m: 60,
    gnss_satellites: 2,
    timestamp_ms: t0 + 5_000,
  });

  // 70 seconds later still occluded -> extended outage discards pending buffer
  const pLoss2 = samplePolylineAtFraction(densifyPolyline(hwy1.polyline, 0.3), 0.38);
  const longLoss = await sendTelemetry({
    session_id: 'sess_13',
    vehicle_id: 'VH-TN-13',
    lat: pLoss2.point.lat,
    lng: pLoss2.point.lng,
    heading_deg: pLoss2.headingDeg,
    speed_kmh: 90,
    accuracy_m: 65,
    gnss_satellites: 1,
    timestamp_ms: t0 + 70_000,
  });
  assert.equal(longLoss.session.pending_uncertain_distance_km, 0);
  assert.equal(longLoss.session.tollable_distance_km, preRes.session.tollable_distance_km);

  // Recovery after >45s should NOT charge the blind 70s gap
  const pRec = samplePolylineAtFraction(densifyPolyline(hwy1.polyline, 0.3), 0.40);
  const rec = await sendTelemetry({
    session_id: 'sess_13',
    vehicle_id: 'VH-TN-13',
    lat: pRec.point.lat,
    lng: pRec.point.lng,
    heading_deg: pRec.headingDeg,
    speed_kmh: 90,
    accuracy_m: 3.0,
    gnss_satellites: 15,
    timestamp_ms: t0 + 75_000,
  });
  assert.equal(rec.session.tollable_distance_km, preRes.session.tollable_distance_km);
  const sec = appCtx.store.listSecurityEvents('sess_13');
  assert.ok(sec.some((e) => e.event_code === 'GNSS_EXTENDED_OUTAGE'));
});

test('14. Early exit at 42 km charges verified 42 km (₹84), NEVER 60 km', async () => {
  const segs = getSegmentsById();
  let t = 1_700_000_000_000;
  for (const id of ['seg_mv_hwy_1', 'seg_mv_hwy_2a', 'seg_mv_hwy_2b', 'seg_mv_hwy_3']) {
    const pts = buildSegmentTrace(segs.get(id)!, 10, 88, t, 0, 1);
    t = pts[pts.length - 1].timestamp_ms + 1500;
    await replayTrace('sess_14', 'VH-TN-14', pts);
  }
  const ex42 = buildSegmentTrace(segs.get('seg_mv_exit_42')!, 3, 42, t + 1500, 0.2, 1, { yawRateDps: 14 });
  await replayTrace('sess_14', 'VH-TN-14', ex42);

  const local42 = buildSegmentTrace(segs.get('seg_mv_local_42')!, 8, 36, ex42[ex42.length - 1].timestamp_ms + 1500, 0.02, 1);
  await replayTrace('sess_14', 'VH-TN-14', local42);

  const closed = await apiJson<{
    session: { tollable_distance_km: number; final_toll_inr: number; payment_status: string };
    payment: { amount_inr: number; status: string };
  }>('POST', '/api/sessions/sess_14/close', { eventType: 'HIGHWAY_EXIT_CLOSED' });

  assert.ok(Math.abs(closed.session.tollable_distance_km - 42.0) < 0.3, `Got ${closed.session.tollable_distance_km}`);
  assert.ok(Math.abs(closed.session.final_toll_inr - 84.0) < 0.6, `Got ₹${closed.session.final_toll_inr}`);
  assert.equal(closed.payment.status, 'SUCCESS');
});

test('15. Virtual toll endpoint at 60 km generates cryptographically signed event & succeeds payment', async () => {
  const segs = getSegmentsById();
  let t = 1_700_000_000_000;
  let last!: TelemetryUpdateResponse;
  for (const id of ['seg_mv_hwy_1', 'seg_mv_hwy_2a', 'seg_mv_hwy_2b', 'seg_mv_hwy_3', 'seg_mv_hwy_4a', 'seg_mv_hwy_4b']) {
    const pts = buildSegmentTrace(segs.get(id)!, 10, 90, t, 0, 1);
    t = pts[pts.length - 1].timestamp_ms + 1000;
    last = await replayTrace('sess_15', 'VH-TN-15', pts);
  }
  assert.equal(last.session.virtual_endpoint_reached, true);
  assert.equal(last.session.state, 'PAYMENT_SUCCESS');
  assert.ok(last.generated_event !== null);
  assert.ok(verifySignedTollEvent(last.generated_event!));
  assert.equal(last.payment?.status, 'SUCCESS');
  assert.ok(Math.abs((last.payment?.amount_inr ?? 0) - 120) < 0.75);
});

test('16. Post-payment driving on service/residential road updates non-tollable km without re-charging', async () => {
  const segs = getSegmentsById();
  let t = 1_700_000_000_000;
  for (const id of ['seg_mv_hwy_1', 'seg_mv_hwy_2a', 'seg_mv_hwy_2b', 'seg_mv_hwy_3', 'seg_mv_hwy_4a', 'seg_mv_hwy_4b']) {
    const pts = buildSegmentTrace(segs.get(id)!, 10, 90, t, 0, 1);
    t = pts[pts.length - 1].timestamp_ms + 1000;
    await replayTrace('sess_16', 'VH-TN-16', pts);
  }

  const exit60 = buildSegmentTrace(segs.get('seg_mv_exit_60')!, 3, 40, t + 1000, 0.2, 1, { yawRateDps: 14 });
  await replayTrace('sess_16', 'VH-TN-16', exit60);
  const svcPost = buildSegmentTrace(segs.get('seg_mv_svc_post60')!, 8, 38, exit60[exit60.length - 1].timestamp_ms + 1000, 0.02, 1);
  const afterDrive = await replayTrace('sess_16', 'VH-TN-16', svcPost);

  const payments = appCtx.store.listPayments('sess_16');
  assert.equal(payments.length, 1);
  assert.equal(afterDrive.session.state, 'PAYMENT_SUCCESS');
  assert.ok(afterDrive.session.non_tollable_distance_km > 4.5);
  assert.ok(Math.abs(afterDrive.session.tollable_distance_km - 60.0) < 0.35);
});

test('17. Duplicate payment settlement triggers are idempotent (never double-charged)', async () => {
  const segs = getSegmentsById();
  const h1 = buildSegmentTrace(segs.get('seg_mv_hwy_1')!, 10, 86, 1_700_000_000_000, 0, 1);
  await replayTrace('sess_17', 'VH-TN-17', h1);

  const c1 = await apiJson<{ payment: { transaction_id: string; amount_inr: number } }>(
    'POST',
    '/api/sessions/sess_17/close',
    { eventType: 'HIGHWAY_EXIT_CLOSED', idempotencyKey: 'idem-fixed-17' }
  );
  const c2 = await apiJson<{ payment: { transaction_id: string; amount_inr: number } }>(
    'POST',
    '/api/sessions/sess_17/close',
    { eventType: 'HIGHWAY_EXIT_CLOSED', idempotencyKey: 'idem-fixed-17' }
  );

  assert.equal(c1.payment.transaction_id, c2.payment.transaction_id);
  assert.equal(appCtx.store.listPayments('sess_17').length, 1);
});

test('18. Closing session while exclusively on non-tollable road generates zero charge & no payment', async () => {
  const segs = getSegmentsById();
  const svc = buildSegmentTrace(segs.get('seg_mv_svc_1')!, 8, 42, 1_700_000_000_000, 0, 0.6);
  await replayTrace('sess_18', 'VH-TN-18', svc);

  const closed = await apiJson<{
    session: { final_toll_inr: number; tollable_distance_km: number };
    event: unknown;
    payment: unknown;
  }>('POST', '/api/sessions/sess_18/close', { eventType: 'MANUAL_CLOSE' });

  assert.equal(closed.session.tollable_distance_km, 0);
  assert.equal(closed.session.final_toll_inr, 0);
  assert.equal(closed.event, null);
  assert.equal(closed.payment, null);
  assert.equal(appCtx.store.listPayments('sess_18').length, 0);
});

test('19. Exit at 15 km, service road to 22 km, re-enter same corridor to 30 km sums only highway km (~23 km)', async () => {
  const segs = getSegmentsById();
  let t = 1_700_000_000_000;
  // 0 -> 15 km highway
  const h1 = buildSegmentTrace(segs.get('seg_mv_hwy_1')!, 12, 88, t, 0, 1);
  await replayTrace('sess_19', 'VH-TN-19', h1);
  t = h1[h1.length - 1].timestamp_ms + 1500;

  // Exit ramp + 7 km service road (15 -> 22 km)
  const ex15 = buildSegmentTrace(segs.get('seg_mv_exit_15')!, 3, 42, t, 0.2, 1, { yawRateDps: 14 });
  await replayTrace('sess_19', 'VH-TN-19', ex15);
  t = ex15[ex15.length - 1].timestamp_ms + 1500;

  const svc2a = buildSegmentTrace(segs.get('seg_mv_svc_2a')!, 10, 42, t, 0.05, 0.95);
  await replayTrace('sess_19', 'VH-TN-19', svc2a);
  t = svc2a[svc2a.length - 1].timestamp_ms + 1500;

  // Re-entry ramp at 22 km -> highway 22..30 km (8 km)
  const re22 = buildSegmentTrace(segs.get('seg_mv_reentry_22')!, 3, 52, t, 0.1, 0.95, { yawRateDps: 12 });
  await replayTrace('sess_19', 'VH-TN-19', re22);
  t = re22[re22.length - 1].timestamp_ms + 1500;

  const h2b = buildSegmentTrace(segs.get('seg_mv_hwy_2b')!, 10, 90, t, 0.02, 1);
  const finalRes = await replayTrace('sess_19', 'VH-TN-19', h2b);

  // Expected: 15 km + ~7.84 km ≈ 22.84 km (definitely NOT 30 km!)
  assert.ok(
    finalRes.session.tollable_distance_km >= 22.2 && finalRes.session.tollable_distance_km <= 23.6,
    `Expected ~23 km, got ${finalRes.session.tollable_distance_km}`
  );
  assert.ok(finalRes.session.non_tollable_distance_km >= 6.0);
});

test('20. Disabled corridor does not accumulate tollable distance even on TOLLABLE_HIGHWAY geometry', async () => {
  await apiJson('PATCH', `/api/corridors/${CORRIDOR_ID}`, { active: false });

  const segs = getSegmentsById();
  const h1 = buildSegmentTrace(segs.get('seg_mv_hwy_1')!, 12, 88, 1_700_000_000_000, 0, 0.5);
  const res = await replayTrace('sess_20', 'VH-TN-20', h1);

  assert.equal(res.session.toll_tracking_active, false);
  assert.equal(res.session.tollable_distance_km, 0);
  assert.equal(res.session.calculated_toll_inr, 0);
});
