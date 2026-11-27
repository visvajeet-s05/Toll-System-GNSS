import express from 'express';
import type { Express } from 'express';
import type {
  CorridorConfig,
  RoadSegment,
  TelemetryInput,
} from '../src/types/tollEngine.ts';
import { seedRoadNetwork } from './data/roadNetworkSeed.ts';
import { TollDatabaseStore } from './db/store.ts';
import { computeBearingDeg, densifyPolyline, polylineLengthKm, samplePolylineAtFraction } from './engine/geo.ts';
import { PaymentEngineService } from './engine/paymentService.ts';
import { TollStateMachineEngine } from './engine/tollStateMachine.ts';
import { snapTraceWithValidation } from './services/roadsApi.ts';

export interface CreateAppOptions {
  dbPath?: string;
}

export function createTollServerApp(options: CreateAppOptions = {}): {
  app: Express;
  store: TollDatabaseStore;
  engine: TollStateMachineEngine;
  paymentService: PaymentEngineService;
} {
  const store = new TollDatabaseStore(options.dbPath);
  seedRoadNetwork(store);
  const engine = new TollStateMachineEngine(store);
  const paymentService = new PaymentEngineService(store);

  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'navic-toll-authoritative-engine',
      corridors: store.listCorridors().length,
      segments: store.listRoadSegments().length,
      timestamp: new Date().toISOString(),
    });
  });

  // ---- Corridors ----
  app.get('/api/corridors', (_req, res) => {
    res.json({ corridors: store.listCorridors() });
  });

  app.get('/api/corridors/:id', (req, res) => {
    const corridor = store.getCorridor(req.params.id);
    if (!corridor) {
      res.status(404).json({ error: 'Corridor not found' });
      return;
    }
    const segments = store.listRoadSegments(corridor.corridor_id);
    res.json({ corridor, segments });
  });

  app.patch('/api/corridors/:id', (req, res) => {
    const existing = store.getCorridor(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Corridor not found' });
      return;
    }
    const body = req.body as Partial<CorridorConfig>;
    const updated: CorridorConfig = {
      ...existing,
      active: typeof body.active === 'boolean' ? body.active : existing.active,
      tariff_per_km_inr:
        typeof body.tariff_per_km_inr === 'number' && body.tariff_per_km_inr >= 0
          ? body.tariff_per_km_inr
          : existing.tariff_per_km_inr,
      virtual_endpoint_chainage_km:
        typeof body.virtual_endpoint_chainage_km === 'number' &&
        body.virtual_endpoint_chainage_km > 0
          ? body.virtual_endpoint_chainage_km
          : existing.virtual_endpoint_chainage_km,
      name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : existing.name,
      updated_at: new Date().toISOString(),
    };
    store.upsertCorridor(updated);
    // Keep segment tariffs synced if corridor base tariff updated
    if (typeof body.tariff_per_km_inr === 'number') {
      const segments = store.listRoadSegments(updated.corridor_id);
      for (const seg of segments) {
        if (seg.is_tollable) {
          store.upsertRoadSegment({
            ...seg,
            tariff_per_km_inr: updated.tariff_per_km_inr,
          });
        }
      }
    }
    res.json({ corridor: updated });
  });

  // ---- Road Segments ----
  app.get('/api/corridors/:id/segments', (req, res) => {
    res.json({ segments: store.listRoadSegments(req.params.id) });
  });

  app.post('/api/corridors/:id/segments', (req, res) => {
    const corridor = store.getCorridor(req.params.id);
    if (!corridor) {
      res.status(404).json({ error: 'Corridor not found' });
      return;
    }
    const seg = req.body as RoadSegment;
    if (!seg.segment_id || !Array.isArray(seg.polyline) || seg.polyline.length < 2) {
      res.status(400).json({ error: 'segment_id and valid polyline (>= 2 points) required' });
      return;
    }
    const normalized: RoadSegment = {
      ...seg,
      corridor_id: corridor.corridor_id,
      segment_length_km: seg.segment_length_km || Number(polylineLengthKm(seg.polyline).toFixed(4)),
      bearing_deg:
        seg.bearing_deg ??
        Number(computeBearingDeg(seg.polyline[0], seg.polyline[seg.polyline.length - 1]).toFixed(2)),
    };
    store.upsertRoadSegment(normalized);
    res.status(201).json({ segment: normalized });
  });

  app.patch('/api/segments/:segmentId', (req, res) => {
    const existing = store.getRoadSegment(req.params.segmentId);
    if (!existing) {
      res.status(404).json({ error: 'Road segment not found' });
      return;
    }
    const patch = req.body as Partial<RoadSegment>;
    const updated: RoadSegment = {
      ...existing,
      ...patch,
      segment_id: existing.segment_id,
      corridor_id: existing.corridor_id,
    };
    store.upsertRoadSegment(updated);
    res.json({ segment: updated });
  });

  app.delete('/api/segments/:segmentId', (req, res) => {
    const deleted = store.deleteRoadSegment(req.params.segmentId);
    res.json({ deleted });
  });

  // ---- Telemetry Ingestion & State Machine ----
  app.post('/api/telemetry/update', (req, res) => {
    try {
      const input = req.body as TelemetryInput & {
        autoSettleOnEndpoint?: boolean;
        simulatePaymentFailure?: boolean;
      };
      if (
        !input.session_id ||
        !input.vehicle_id ||
        !input.corridor_id ||
        typeof input.lat !== 'number' ||
        typeof input.lng !== 'number'
      ) {
        res.status(400).json({
          error: 'session_id, vehicle_id, corridor_id, lat, lng are required',
        });
        return;
      }

      const result = engine.processTelemetry(
        {
          ...input,
          timestamp_ms: input.timestamp_ms ?? Date.now(),
          heading_deg: input.heading_deg ?? 0,
          speed_kmh: input.speed_kmh ?? 60,
          accuracy_m: input.accuracy_m ?? 4.5,
        },
        {
          autoSettleOnEndpoint: input.autoSettleOnEndpoint,
          simulatePaymentFailure: input.simulatePaymentFailure,
        }
      );
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Telemetry processing failed',
      });
    }
  });

  // ---- Sessions, Events, Payments, Audit ----
  app.get('/api/sessions', (_req, res) => {
    res.json({ sessions: store.listSessions() });
  });

  app.get('/api/sessions/:sessionId', (req, res) => {
    const session = store.getSession(req.params.sessionId);
    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    res.json({
      session,
      events: store.listTollEvents(session.session_id),
      payments: store.listPayments(session.session_id),
      security_events: store.listSecurityEvents(session.session_id),
    });
  });

  app.post('/api/sessions/:sessionId/close', (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        eventType?: 'VIRTUAL_ENDPOINT_REACHED' | 'HIGHWAY_EXIT_CLOSED' | 'MANUAL_CLOSE';
        simulatePaymentFailure?: boolean;
        idempotencyKey?: string;
      };
      const result = engine.closeAndSettleSession(
        req.params.sessionId,
        body.eventType ?? 'HIGHWAY_EXIT_CLOSED',
        {
          simulatePaymentFailure: body.simulatePaymentFailure,
          idempotencyKey: body.idempotencyKey,
        }
      );
      res.json(result);
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'Unable to close session',
      });
    }
  });

  app.post('/api/payments/:idempotencyKey/retry', (req, res) => {
    const updated = paymentService.retryFailedPayment(req.params.idempotencyKey);
    if (!updated) {
      res.status(404).json({ error: 'Payment transaction not found' });
      return;
    }
    res.json({ payment: updated });
  });

  app.get('/api/events', (req, res) => {
    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId : undefined;
    res.json({ events: store.listTollEvents(sessionId) });
  });

  app.get('/api/payments', (req, res) => {
    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId : undefined;
    res.json({ payments: store.listPayments(sessionId) });
  });

  app.get('/api/security-events', (req, res) => {
    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId : undefined;
    res.json({ security_events: store.listSecurityEvents(sessionId) });
  });

  app.post('/api/roads/snap', async (req, res) => {
    const body = req.body as { corridor_id?: string; points?: Array<{ lat: number; lng: number }> };
    if (!body.corridor_id || !Array.isArray(body.points)) {
      res.status(400).json({ error: 'corridor_id and points[] required' });
      return;
    }
    const segments = store.listRoadSegments(body.corridor_id);
    const snapped = await snapTraceWithValidation(body.points, segments);
    res.json(snapped);
  });

  // ---- Demo Scenario Trace Builder & Replay Helper ----
  app.post('/api/demo/scenario-trace', (req, res) => {
    const body = req.body as {
      corridor_id?: string;
      scenario?:
        | 'full_60km_and_exit'
        | 'early_exit_42km'
        | 'parallel_service_road'
        | 'overpass_crossing'
        | 'exit_and_reentry';
    };
    const corridorId = body.corridor_id ?? 'maduravoyal-bypass-60km';
    const scenario = body.scenario ?? 'full_60km_and_exit';
    const segments = store.listRoadSegments(corridorId);

    const byId = new Map(segments.map((s) => [s.segment_id, s]));
    const trace: Array<{
      lat: number;
      lng: number;
      heading_deg: number;
      speed_kmh: number;
      accuracy_m: number;
      expected_road: string;
    }> = [];

    const pushSegmentPoints = (
      segId: string,
      steps: number,
      speedKmh: number,
      expectedRoad: string,
      maxFrac = 1.0,
      minFrac = 0.0
    ) => {
      const seg = byId.get(segId);
      if (!seg) return;
      const dense = densifyPolyline(seg.polyline, 0.5);
      for (let i = 0; i <= steps; i++) {
        const f = minFrac + (i / steps) * (maxFrac - minFrac);
        const s = samplePolylineAtFraction(dense, f);
        trace.push({
          lat: s.point.lat,
          lng: s.point.lng,
          heading_deg: Number(s.headingDeg.toFixed(1)),
          speed_kmh: speedKmh,
          accuracy_m: 3.2,
          expected_road: expectedRoad,
        });
      }
    };

    if (corridorId === 'maduravoyal-bypass-60km') {
      if (scenario === 'full_60km_and_exit') {
        pushSegmentPoints('seg_mv_hwy_1', 12, 86, 'TOLLABLE_HIGHWAY');
        pushSegmentPoints('seg_mv_hwy_2a', 6, 90, 'TOLLABLE_HIGHWAY');
        pushSegmentPoints('seg_mv_hwy_2b', 7, 88, 'TOLLABLE_HIGHWAY');
        pushSegmentPoints('seg_mv_hwy_3', 10, 92, 'TOLLABLE_HIGHWAY');
        pushSegmentPoints('seg_mv_hwy_4a', 4, 88, 'TOLLABLE_HIGHWAY');
        pushSegmentPoints('seg_mv_hwy_4b', 12, 86, 'TOLLABLE_HIGHWAY');
        pushSegmentPoints('seg_mv_exit_60', 3, 42, 'EXIT_RAMP');
        pushSegmentPoints('seg_mv_svc_post60', 6, 40, 'SERVICE_ROAD');
        pushSegmentPoints('seg_mv_res_post60', 6, 32, 'RESIDENTIAL_ROAD');
      } else if (scenario === 'early_exit_42km') {
        pushSegmentPoints('seg_mv_hwy_1', 10, 86, 'TOLLABLE_HIGHWAY');
        pushSegmentPoints('seg_mv_hwy_2a', 5, 90, 'TOLLABLE_HIGHWAY');
        pushSegmentPoints('seg_mv_hwy_2b', 6, 88, 'TOLLABLE_HIGHWAY');
        pushSegmentPoints('seg_mv_hwy_3', 10, 84, 'TOLLABLE_HIGHWAY');
        pushSegmentPoints('seg_mv_exit_42', 3, 40, 'EXIT_RAMP');
        pushSegmentPoints('seg_mv_local_42', 5, 38, 'LOCAL_ROAD');
        pushSegmentPoints('seg_mv_res_42', 6, 30, 'RESIDENTIAL_ROAD');
      } else if (scenario === 'parallel_service_road') {
        pushSegmentPoints('seg_mv_svc_1', 12, 42, 'SERVICE_ROAD');
        pushSegmentPoints('seg_mv_svc_2a', 6, 40, 'SERVICE_ROAD');
        pushSegmentPoints('seg_mv_svc_2b', 7, 44, 'SERVICE_ROAD');
        pushSegmentPoints('seg_mv_svc_3', 8, 38, 'SERVICE_ROAD');
      } else if (scenario === 'overpass_crossing') {
        pushSegmentPoints('seg_mv_flyover_12', 12, 52, 'FLYOVER');
      } else if (scenario === 'exit_and_reentry') {
        pushSegmentPoints('seg_mv_hwy_1', 10, 86, 'TOLLABLE_HIGHWAY');
        pushSegmentPoints('seg_mv_exit_15', 3, 42, 'EXIT_RAMP');
        pushSegmentPoints('seg_mv_svc_2a', 6, 40, 'SERVICE_ROAD');
        pushSegmentPoints('seg_mv_reentry_22', 3, 48, 'ENTRY_RAMP');
        pushSegmentPoints('seg_mv_hwy_2b', 7, 90, 'TOLLABLE_HIGHWAY');
      }
    } else {
      const mainSeg = segments.find((s) => s.is_tollable);
      const exitSeg = segments.find((s) => s.road_classification === 'EXIT_RAMP');
      const svcSeg = segments.find((s) => s.road_classification === 'SERVICE_ROAD');
      if (scenario === 'parallel_service_road' && svcSeg) {
        pushSegmentPoints(svcSeg.segment_id, 24, 42, 'SERVICE_ROAD');
      } else if (mainSeg) {
        pushSegmentPoints(mainSeg.segment_id, 24, 96, 'TOLLABLE_HIGHWAY');
        if (exitSeg) pushSegmentPoints(exitSeg.segment_id, 2, 44, 'EXIT_RAMP');
        if (svcSeg) pushSegmentPoints(svcSeg.segment_id, 8, 40, 'SERVICE_ROAD', 0.65, 0.5);
      }
    }

    res.json({ corridor_id: corridorId, scenario, trace });
  });

  app.post('/api/demo/reset', (_req, res) => {
    store.clearRuntimeTables();
    res.json({ reset: true });
  });

  return { app, store, engine, paymentService };
}

// Start HTTP server if executed directly
const isDirectRun =
  process.argv[1] &&
  (process.argv[1].endsWith('server\\index.ts') || process.argv[1].endsWith('server/index.ts'));

if (isDirectRun) {
  const port = Number(process.env.API_PORT || 3001);
  const { app } = createTollServerApp();
  app.listen(port, '0.0.0.0', () => {
    console.log(`[NavIC-Toll Authoritative Engine] Listening on http://localhost:${port}`);
  });
}
