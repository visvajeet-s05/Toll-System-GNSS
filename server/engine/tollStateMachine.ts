import { randomUUID } from 'node:crypto';
import type {
  CorridorConfig,
  PaymentTransaction,
  RoadSegment,
  SignedTollEvent,
  TelemetryInput,
  TelemetryUpdateResponse,
  TollSegmentSession,
  TollState,
} from '../../src/types/tollEngine.ts';
import type { TollDatabaseStore } from '../db/store.ts';
import { haversineKm } from './geo.ts';
import { getCategoryMultiplier, PaymentEngineService } from './paymentService.ts';
import { matchTelemetryToRoadNetwork } from './roadMatcher.ts';

const TELEPORT_MAX_IMPLIED_SPEED_KMH = 260;
const BRIEF_GNSS_LOSS_WINDOW_MS = 15_000;
const LONG_GNSS_LOSS_WINDOW_MS = 45_000;
const MAX_PENDING_UNCERTAIN_KM = 0.6;
const EXIT_CONFIRM_MIN_SAMPLES = 2;
const VIRTUAL_ENDPOINT_SNAP_KM = 0.08;

export interface ProcessTelemetryOptions {
  autoSettleOnEndpoint?: boolean;
  simulatePaymentFailure?: boolean;
}

export class TollStateMachineEngine {
  private paymentService: PaymentEngineService;

  constructor(private store: TollDatabaseStore) {
    this.paymentService = new PaymentEngineService(store);
  }

  public getOrCreateSession(input: TelemetryInput, corridor: CorridorConfig): TollSegmentSession {
    const existing = this.store.getSession(input.session_id);
    if (existing) {
      return existing;
    }
    const vehicleCategory = input.vehicle_category ?? 'LMV_CAR';
    const effectiveRate = Number(
      (corridor.tariff_per_km_inr * getCategoryMultiplier(vehicleCategory)).toFixed(4)
    );
    const session: TollSegmentSession = {
      session_id: input.session_id,
      vehicle_id: input.vehicle_id,
      vehicle_category: vehicleCategory,
      corridor_id: corridor.corridor_id,
      state: 'IDLE',
      toll_tracking_active: false,
      tollable_distance_km: 0,
      pending_uncertain_distance_km: 0,
      non_tollable_distance_km: 0,
      total_distance_km: 0,
      tariff_per_km_inr: effectiveRate,
      calculated_toll_inr: 0,
      final_toll_inr: null,
      matched_segment_id: null,
      matched_segment_name: null,
      last_confirmed_tollable_segment_id: null,
      matched_classification: 'UNKNOWN',
      match_confidence: 0,
      state_reason: 'Session initialized in IDLE state',
      uncertainty_radius_m: input.accuracy_m,
      entry_chainage_km: null,
      current_chainage_km: null,
      current_lat: input.lat,
      current_lng: input.lng,
      current_heading_deg: input.heading_deg,
      current_speed_kmh: input.speed_kmh,
      virtual_endpoint_reached: false,
      gnss_loss_started_at_ms: null,
      exit_candidate_count: 0,
      non_tollable_candidate_count: 0,
      last_timestamp_ms: null,
      last_point: null,
      payment_status: 'NONE',
      latest_event_id: null,
      latest_receipt_id: null,
      segment_trail: [],
      matched_path: [],
      updated_at_ms: input.timestamp_ms,
    };
    this.store.upsertSession(session);
    return session;
  }

  public processTelemetry(
    input: TelemetryInput,
    options: ProcessTelemetryOptions = {}
  ): TelemetryUpdateResponse {
    const corridor = this.store.getCorridor(input.corridor_id);
    if (!corridor) {
      throw new Error(`Unknown corridor_id: ${input.corridor_id}`);
    }

    const session = this.getOrCreateSession(input, corridor);
    const segments = this.store.listRoadSegments(corridor.corridor_id);
    const prevSegment = session.matched_segment_id
      ? segments.find((s) => s.segment_id === session.matched_segment_id) ?? null
      : null;

    // 1. Check OBU tamper state immediately
    if (input.tamper_mode && input.tamper_mode !== 'none') {
      session.state = 'DEVICE_TAMPERED';
      session.toll_tracking_active = false;
      session.state_reason = `OBU hardware tamper detected: ${input.tamper_mode}`;
      session.updated_at_ms = input.timestamp_ms;
      this.store.upsertSession(session);
      this.logSecurityEvent(session, 'CRITICAL', `TAMPER_${input.tamper_mode.toUpperCase()}`, session.state_reason, input);
      this.logTelemetry(input, session, false);
      const match = matchTelemetryToRoadNetwork(input, { segments, previousSegment: prevSegment, session });
      return {
        session,
        match,
        distance_delta_km: 0,
        tollable_delta_km: 0,
        non_tollable_delta_km: 0,
        generated_event: null,
        payment: null,
        rejected_jump: false,
      };
    }

    // 2. Teleport / GNSS spike guard before distance updates
    let rawDeltaKm = 0;
    let deltaMs = 0;
    if (session.last_point && session.last_timestamp_ms !== null) {
      rawDeltaKm = haversineKm(session.last_point, { lat: input.lat, lng: input.lng });
      deltaMs = Math.max(0, input.timestamp_ms - session.last_timestamp_ms);
      const deltaHours = deltaMs / 3_600_000;
      const impliedSpeedKmh = deltaHours > 1e-6 ? rawDeltaKm / deltaHours : 0;

      if (rawDeltaKm > 0.35 && impliedSpeedKmh > TELEPORT_MAX_IMPLIED_SPEED_KMH) {
        session.state_reason = `Rejected implausible GNSS jump (${rawDeltaKm.toFixed(2)} km at ${Math.round(impliedSpeedKmh)} km/h implied)`;
        if (session.state === 'TOLL_TRACKING_ACTIVE') {
          session.state = 'TEMPORARY_POSITION_UNCERTAIN';
          session.gnss_loss_started_at_ms ??= input.timestamp_ms;
        }
        session.toll_tracking_active = false;
        session.updated_at_ms = input.timestamp_ms;
        this.store.upsertSession(session);
        this.logSecurityEvent(
          session,
          'WARNING',
          'GNSS_JUMP_REJECTED',
          session.state_reason,
          { rawDeltaKm, impliedSpeedKmh }
        );
        this.logTelemetry(input, session, false);
        const match = matchTelemetryToRoadNetwork(input, { segments, previousSegment: prevSegment, session });
        return {
          session,
          match,
          distance_delta_km: 0,
          tollable_delta_km: 0,
          non_tollable_delta_km: 0,
          generated_event: null,
          payment: null,
          rejected_jump: true,
        };
      }
    }

    // 3. Sequential probabilistic road matching
    const match = matchTelemetryToRoadNetwork(input, {
      segments,
      previousSegment: prevSegment,
      session,
    });

    session.uncertainty_radius_m = input.accuracy_m;
    session.current_heading_deg = input.heading_deg;
    session.current_speed_kmh = input.speed_kmh;
    session.updated_at_ms = input.timestamp_ms;
    session.match_confidence = match.confidence;
    session.matched_classification = match.classification;
    session.matched_segment_id = match.matched_segment?.segment_id ?? null;
    session.matched_segment_name = match.matched_segment?.name ?? null;

    let tollableDeltaKm = 0;
    let nonTollableDeltaKm = 0;
    let generatedEvent: SignedTollEvent | null = null;
    let payment: PaymentTransaction | null = null;

    // 4. Disabled corridor guard (Test 20)
    if (!corridor.active) {
      session.toll_tracking_active = false;
      if (match.status === 'CONFIRMED' && match.matched_segment) {
        session.state = 'NON_TOLLABLE_ROAD';
      }
      session.state_reason = `Corridor ${corridor.corridor_id} tolling disabled by authority`;
      nonTollableDeltaKm = rawDeltaKm;
      this.applyDistancesAndPersist(session, input, match.projected_point, match.matched_segment, rawDeltaKm, 0, nonTollableDeltaKm);
      return {
        session,
        match,
        distance_delta_km: rawDeltaKm,
        tollable_delta_km: 0,
        non_tollable_delta_km: nonTollableDeltaKm,
        generated_event: null,
        payment: null,
        rejected_jump: false,
      };
    }

    // 5. Post-virtual-endpoint completion guard (Test 16)
    if (session.virtual_endpoint_reached && !match.is_tollable) {
      session.toll_tracking_active = false;
      session.state_reason =
        'Virtual toll completed; subsequent non-tollable travel adds 0 chargeable km';
      nonTollableDeltaKm = rawDeltaKm;
      this.applyDistancesAndPersist(
        session,
        input,
        match.projected_point,
        match.matched_segment,
        rawDeltaKm,
        0,
        nonTollableDeltaKm
      );
      return {
        session,
        match,
        distance_delta_km: rawDeltaKm,
        tollable_delta_km: 0,
        non_tollable_delta_km: nonTollableDeltaKm,
        generated_event: null,
        payment: null,
        rejected_jump: false,
      };
    }

    // 6. State machine evaluation
    if (match.status === 'UNCERTAIN') {
      session.gnss_loss_started_at_ms ??= input.timestamp_ms;
      const outageMs = input.timestamp_ms - session.gnss_loss_started_at_ms;
      const wasTracking =
        session.state === 'TOLL_TRACKING_ACTIVE' ||
        session.state === 'TEMPORARY_POSITION_UNCERTAIN';

      if (wasTracking && outageMs <= BRIEF_GNSS_LOSS_WINDOW_MS) {
        session.state = 'TEMPORARY_POSITION_UNCERTAIN';
        session.toll_tracking_active = false;
        const imuEstimatedKm =
          rawDeltaKm > 0
            ? rawDeltaKm
            : deltaMs > 0
              ? (Math.max(0, input.speed_kmh) * deltaMs) / 3_600_000
              : 0;
        session.pending_uncertain_distance_km = Number(
          Math.min(MAX_PENDING_UNCERTAIN_KM, session.pending_uncertain_distance_km + imuEstimatedKm).toFixed(4)
        );
        session.state_reason = `Brief GNSS degradation (${(outageMs / 1000).toFixed(1)}s); holding pending segment continuity`;
      } else if (outageMs > LONG_GNSS_LOSS_WINDOW_MS) {
        // Extended outage (>45s): DO NOT blindly charge unverified distance!
        session.state = 'TEMPORARY_POSITION_UNCERTAIN';
        session.toll_tracking_active = false;
        session.pending_uncertain_distance_km = 0;
        session.state_reason = `Extended GNSS outage (${(outageMs / 1000).toFixed(0)}s); pending distance discarded until verified highway re-lock`;
        this.logSecurityEvent(
          session,
          'WARNING',
          'GNSS_EXTENDED_OUTAGE',
          session.state_reason,
          { outageMs }
        );
      } else {
        session.state = 'TEMPORARY_POSITION_UNCERTAIN';
        session.toll_tracking_active = false;
        session.state_reason = match.reason;
      }

      this.applyDistancesAndPersist(session, input, input, match.matched_segment, rawDeltaKm, 0, 0);
      return {
        session,
        match,
        distance_delta_km: rawDeltaKm,
        tollable_delta_km: 0,
        non_tollable_delta_km: 0,
        generated_event: null,
        payment: null,
        rejected_jump: false,
      };
    }

    if (match.status === 'NO_MATCH' || !match.matched_segment) {
      session.toll_tracking_active = false;
      session.state = 'NON_TOLLABLE_ROAD';
      session.pending_uncertain_distance_km = 0;
      session.gnss_loss_started_at_ms = null;
      session.state_reason = match.reason;
      nonTollableDeltaKm = rawDeltaKm;
      this.applyDistancesAndPersist(session, input, input, null, rawDeltaKm, 0, nonTollableDeltaKm);
      return {
        session,
        match,
        distance_delta_km: rawDeltaKm,
        tollable_delta_km: 0,
        non_tollable_delta_km: nonTollableDeltaKm,
        generated_event: null,
        payment: null,
        rejected_jump: false,
      };
    }

    // Confirmed segment match!
    const seg = match.matched_segment;
    const prevGnssLossMs =
      session.gnss_loss_started_at_ms !== null
        ? input.timestamp_ms - session.gnss_loss_started_at_ms
        : 0;

    if (seg.is_tollable) {
      // Check if we recovered from a brief uncertainty on the highway
      let recoveredBriefPendingKm = 0;
      if (
        session.state === 'TEMPORARY_POSITION_UNCERTAIN' &&
        session.pending_uncertain_distance_km > 0 &&
        prevGnssLossMs <= BRIEF_GNSS_LOSS_WINDOW_MS &&
        session.last_confirmed_tollable_segment_id
      ) {
        // Reconcile pending brief outage distance only when recovered onto TOLLABLE_HIGHWAY
        recoveredBriefPendingKm = session.pending_uncertain_distance_km;
      } else if (rawDeltaKm > 0 && prevGnssLossMs > LONG_GNSS_LOSS_WINDOW_MS) {
        // Extended outage recovery: only lock onto new highway position, do NOT charge blind gap
        this.logSecurityEvent(
          session,
          'INFO',
          'GNSS_RECOVERY_AFTER_LONG_OUTAGE',
          `Re-locked onto ${seg.segment_id} after ${(prevGnssLossMs / 1000).toFixed(0)}s outage without charging unverified gap`,
          { rawDeltaKm, prevGnssLossMs }
        );
        rawDeltaKm = 0;
      }
      session.pending_uncertain_distance_km = 0;
      session.gnss_loss_started_at_ms = null;
      session.exit_candidate_count = 0;
      session.non_tollable_candidate_count = 0;

      const wasOffHighway =
        session.state === 'IDLE' ||
        session.state === 'APPROACHING_TOLLABLE_ROAD' ||
        session.state === 'NON_TOLLABLE_ROAD' ||
        session.state === 'POSSIBLE_HIGHWAY_EXIT';

      // First sample entering highway transitions cleanly to active; compute distance only from points inside tollable road
      if (session.state === 'IDLE' || session.state === 'APPROACHING_TOLLABLE_ROAD') {
        session.entry_chainage_km ??= match.chainage_km;
        session.state = 'TOLL_TRACKING_ACTIVE';
        session.toll_tracking_active = true;
        session.state_reason = `Entered verified ${seg.name}`;
        // If previously on ENTRY_RAMP / APPROACH, don't retroactively charge the off-highway approach delta
        tollableDeltaKm = wasOffHighway && prevSegment && !prevSegment.is_tollable ? 0 : rawDeltaKm;
      } else if (session.state === 'NON_TOLLABLE_ROAD' || session.state === 'POSSIBLE_HIGHWAY_EXIT') {
        // Resuming after off-highway stretch (Test 7 & Test 19): never charge the off-highway gap!
        session.state = 'TOLL_TRACKING_ACTIVE';
        session.toll_tracking_active = true;
        session.state_reason = `Resumed toll tracking on verified highway re-entry (${seg.name})`;
        tollableDeltaKm = 0;
        if (rawDeltaKm > 0 && prevSegment && !prevSegment.is_tollable) {
          nonTollableDeltaKm = rawDeltaKm;
        }
      } else {
        session.state = 'TOLL_TRACKING_ACTIVE';
        session.toll_tracking_active = true;
        session.state_reason = `Toll tracking active on ${seg.name}`;
        tollableDeltaKm = rawDeltaKm + recoveredBriefPendingKm;
      }

      // Enforce accurate chainage-bounded projection along the highway mainline so consecutive points along the bypass
      // never drift past calibrated corridor chainage or undercount slightly curved paths
      const prevChainage = session.current_chainage_km;
      if (
        prevSegment?.is_tollable &&
        prevChainage !== null &&
        match.chainage_km >= prevChainage &&
        prevGnssLossMs <= LONG_GNSS_LOSS_WINDOW_MS &&
        recoveredBriefPendingKm === 0
      ) {
        const chainageDelta = match.chainage_km - prevChainage;
        if (chainageDelta > 0 && chainageDelta < Math.max(0.5, rawDeltaKm * 1.35)) {
          tollableDeltaKm = chainageDelta;
        }
      }

      session.current_chainage_km = match.chainage_km;
      session.last_confirmed_tollable_segment_id = seg.segment_id;

      // Update distance before checking virtual endpoint threshold
      this.applyDistancesAndPersist(
        session,
        input,
        match.projected_point,
        seg,
        rawDeltaKm,
        tollableDeltaKm,
        nonTollableDeltaKm
      );

      // Virtual endpoint auto-close check (e.g. 60.00 km on Maduravoyal Demo Corridor)
      const nearVirtualEndpoint =
        match.chainage_km >= corridor.virtual_endpoint_chainage_km - VIRTUAL_ENDPOINT_SNAP_KM ||
        session.tollable_distance_km >= corridor.virtual_endpoint_chainage_km - VIRTUAL_ENDPOINT_SNAP_KM;

      if (nearVirtualEndpoint && !session.virtual_endpoint_reached && options.autoSettleOnEndpoint !== false) {
        const settlement = this.settleSessionInternal(session, corridor, 'VIRTUAL_ENDPOINT_REACHED', {
          simulatePaymentFailure: options.simulatePaymentFailure,
        });
        generatedEvent = settlement.event;
        payment = settlement.payment;
      }

      return {
        session,
        match,
        distance_delta_km: rawDeltaKm,
        tollable_delta_km: Number(tollableDeltaKm.toFixed(4)),
        non_tollable_delta_km: Number(nonTollableDeltaKm.toFixed(4)),
        generated_event: generatedEvent,
        payment,
        rejected_jump: false,
      };
    }

    // Matched a NON-TOLLABLE segment (ENTRY_RAMP, EXIT_RAMP, SERVICE_ROAD, LOCAL_ROAD, RESIDENTIAL_ROAD, FLYOVER, UNDERPASS, CONNECTOR)
    session.gnss_loss_started_at_ms = null;
    session.pending_uncertain_distance_km = 0;
    nonTollableDeltaKm = rawDeltaKm;
    tollableDeltaKm = 0;

    if (seg.road_classification === 'ENTRY_RAMP') {
      session.toll_tracking_active = false;
      session.state = 'APPROACHING_TOLLABLE_ROAD';
      session.state_reason = `Approaching tollable highway via ${seg.name} (0 chargeable km on ramp)`;
    } else if (
      session.state === 'TOLL_TRACKING_ACTIVE' ||
      session.state === 'TEMPORARY_POSITION_UNCERTAIN'
    ) {
      if (seg.road_classification === 'EXIT_RAMP') {
        // Explicit exit ramp immediately freezes tollable accumulation and enters POSSIBLE_HIGHWAY_EXIT
        session.exit_candidate_count = 1;
        session.non_tollable_candidate_count = 1;
        session.toll_tracking_active = false;
        session.state = 'POSSIBLE_HIGHWAY_EXIT';
        session.state_reason = `Detected exit maneuver onto ${seg.name}; toll accumulation paused`;
      } else {
        session.non_tollable_candidate_count += 1;
        session.toll_tracking_active = false;
        if (session.non_tollable_candidate_count >= EXIT_CONFIRM_MIN_SAMPLES) {
          session.state = 'NON_TOLLABLE_ROAD';
          session.state_reason = `Confirmed exit onto ${seg.road_classification} (${seg.name}); toll accumulation STOPPED`;
        } else {
          session.state = 'POSSIBLE_HIGHWAY_EXIT';
          session.state_reason = `Possible highway exit onto ${seg.road_classification}; verifying exit continuity (0 km added)`;
        }
      }
    } else if (session.state === 'POSSIBLE_HIGHWAY_EXIT') {
      session.non_tollable_candidate_count += 1;
      session.toll_tracking_active = false;
      if (
        seg.road_classification !== 'EXIT_RAMP' ||
        session.non_tollable_candidate_count >= EXIT_CONFIRM_MIN_SAMPLES
      ) {
        session.state = 'NON_TOLLABLE_ROAD';
        session.state_reason = `Confirmed ${seg.road_classification} (${seg.name}); non-tollable distance does not increase toll`;
      } else {
        session.state_reason = `Traversing ${seg.name} (0 chargeable km)`;
      }
    } else {
      session.toll_tracking_active = false;
      // Preserve terminal completion/payment status if section already settled after exit, while updating non-tollable stats
      const isSettledState =
        session.state === 'PAYMENT_SUCCESS' ||
        session.state === 'PAYMENT_PENDING' ||
        session.state === 'TOLL_SECTION_COMPLETED';
      if (!isSettledState) {
        session.state = 'NON_TOLLABLE_ROAD';
      }
      session.state_reason = `${seg.road_classification} (${seg.name}) — Toll tracking OFF (+0 tollable km)`;
    }

    this.applyDistancesAndPersist(
      session,
      input,
      match.projected_point,
      seg,
      rawDeltaKm,
      0,
      nonTollableDeltaKm
    );

    return {
      session,
      match,
      distance_delta_km: rawDeltaKm,
      tollable_delta_km: 0,
      non_tollable_delta_km: Number(nonTollableDeltaKm.toFixed(4)),
      generated_event: null,
      payment: null,
      rejected_jump: false,
    };
  }

  /**
   * Explicitly closes the active toll section (e.g., on sustained early exit at 42 km or session end),
   * emits a cryptographically signed event, and processes idempotent payment.
   */
  public closeAndSettleSession(
    sessionId: string,
    eventType: 'VIRTUAL_ENDPOINT_REACHED' | 'HIGHWAY_EXIT_CLOSED' | 'MANUAL_CLOSE' = 'HIGHWAY_EXIT_CLOSED',
    options: { simulatePaymentFailure?: boolean; idempotencyKey?: string } = {}
  ): {
    session: TollSegmentSession;
    event: SignedTollEvent | null;
    payment: PaymentTransaction | null;
  } {
    const session = this.store.getSession(sessionId);
    if (!session) {
      throw new Error(`Session not found: ${sessionId}`);
    }
    const corridor = this.store.getCorridor(session.corridor_id);
    if (!corridor) {
      throw new Error(`Corridor not found: ${session.corridor_id}`);
    }

    if (session.tollable_distance_km <= 0.001) {
      session.toll_tracking_active = false;
      session.state = 'NON_TOLLABLE_ROAD';
      session.final_toll_inr = 0;
      session.state_reason = 'Closed with 0.00 km verified tollable travel (no toll charged)';
      session.updated_at_ms = Date.now();
      this.store.upsertSession(session);
      return { session, event: null, payment: null };
    }

    const res = this.settleSessionInternal(session, corridor, eventType, options);
    return { session, event: res.event, payment: res.payment };
  }

  private settleSessionInternal(
    session: TollSegmentSession,
    corridor: CorridorConfig,
    eventType: 'VIRTUAL_ENDPOINT_REACHED' | 'HIGHWAY_EXIT_CLOSED' | 'MANUAL_CLOSE',
    options: { simulatePaymentFailure?: boolean; idempotencyKey?: string }
  ): { event: SignedTollEvent; payment: PaymentTransaction } {
    if (eventType === 'VIRTUAL_ENDPOINT_REACHED') {
      session.virtual_endpoint_reached = true;
    }
    session.toll_tracking_active = false;
    session.state = 'TOLL_SECTION_COMPLETED';
    session.payment_status = 'PENDING';

    const idempotencyKey =
      options.idempotencyKey ??
      `${session.session_id}:${corridor.corridor_id}:${eventType}:${session.entry_chainage_km?.toFixed(2) ?? '0'}`;

    const event = this.paymentService.generateSignedTollEvent({
      session,
      corridor,
      eventType,
      idempotencyKey,
    });

    session.state = 'PAYMENT_PENDING';
    session.latest_event_id = event.event_id;
    session.final_toll_inr = event.total_toll_inr;
    this.store.upsertSession(session);

    const payment = this.paymentService.processPayment({
      event,
      simulateFailure: options.simulatePaymentFailure,
    });

    session.payment_status = payment.status;
    session.latest_receipt_id = payment.receipt_number;
    session.state = payment.status === 'SUCCESS' ? 'PAYMENT_SUCCESS' : 'PAYMENT_FAILED';
    session.state_reason =
      payment.status === 'SUCCESS'
        ? `Toll settled for ${event.verified_tollable_distance_km.toFixed(2)} km (₹${payment.amount_inr.toFixed(2)})`
        : `Payment failed (${payment.failure_reason})`;
    this.store.upsertSession(session);

    return { event, payment };
  }

  private applyDistancesAndPersist(
    session: TollSegmentSession,
    input: TelemetryInput,
    recordedPoint: { lat: number; lng: number },
    matchedSeg: RoadSegment | null,
    rawDeltaKm: number,
    tollableDeltaKm: number,
    nonTollableDeltaKm: number
  ): void {
    session.tollable_distance_km = Number(
      (session.tollable_distance_km + tollableDeltaKm).toFixed(4)
    );
    session.non_tollable_distance_km = Number(
      (session.non_tollable_distance_km + nonTollableDeltaKm).toFixed(4)
    );
    session.total_distance_km = Number(
      (session.total_distance_km + rawDeltaKm).toFixed(4)
    );
    session.calculated_toll_inr = Number(
      (session.tollable_distance_km * session.tariff_per_km_inr).toFixed(2)
    );
    session.current_lat = recordedPoint.lat;
    session.current_lng = recordedPoint.lng;
    session.last_point = { lat: input.lat, lng: input.lng };
    session.last_timestamp_ms = input.timestamp_ms;

    if (matchedSeg) {
      const lastEntry = session.segment_trail[session.segment_trail.length - 1];
      const deltaForSeg = matchedSeg.is_tollable ? tollableDeltaKm : nonTollableDeltaKm;
      if (lastEntry && lastEntry.segment_id === matchedSeg.segment_id) {
        lastEntry.distance_km = Number((lastEntry.distance_km + deltaForSeg).toFixed(4));
      } else {
        session.segment_trail.push({
          segment_id: matchedSeg.segment_id,
          name: matchedSeg.name,
          classification: matchedSeg.road_classification,
          is_tollable: matchedSeg.is_tollable,
          distance_km: Number(deltaForSeg.toFixed(4)),
          entered_at_ms: input.timestamp_ms,
        });
      }
    }

    if (
      session.matched_path.length === 0 ||
      haversineKm(session.matched_path[session.matched_path.length - 1], recordedPoint) > 0.02
    ) {
      session.matched_path.push({
        lat: Number(recordedPoint.lat.toFixed(6)),
        lng: Number(recordedPoint.lng.toFixed(6)),
      });
    }

    this.store.upsertSession(session);
    this.logTelemetry(input, session, true);
  }

  private logTelemetry(input: TelemetryInput, session: TollSegmentSession, accepted: boolean): void {
    this.store.insertTelemetryLog({
      ...input,
      id: `tel_${randomUUID().slice(0, 12)}`,
      matched_segment_id: session.matched_segment_id,
      toll_state: session.state,
      accepted,
      created_at: new Date().toISOString(),
    });
  }

  private logSecurityEvent(
    session: TollSegmentSession,
    severity: 'INFO' | 'WARNING' | 'CRITICAL',
    eventCode: string,
    message: string,
    metadata: unknown
  ): void {
    this.store.insertSecurityEvent({
      id: `sec_${randomUUID().slice(0, 10)}`,
      session_id: session.session_id,
      vehicle_id: session.vehicle_id,
      severity,
      event_code: eventCode,
      message,
      metadata_json: JSON.stringify(metadata),
      created_at: new Date().toISOString(),
    });
  }
}
