import { createHash, createHmac, randomUUID } from 'node:crypto';
import type {
  CorridorConfig,
  PaymentTransaction,
  SignedTollEvent,
  TollSegmentSession,
  VehicleCategory,
} from '../../src/types/tollEngine.ts';
import type { TollDatabaseStore } from '../db/store.ts';

const DEFAULT_DEV_SIGNING_KEY = 'navic-toll-authoritative-hmac-dev-key-v1';

function getSigningSecret(): string {
  return process.env.TOLL_SIGNING_SECRET || DEFAULT_DEV_SIGNING_KEY;
}

export function computePayloadDigest(payload: Record<string, unknown>): string {
  const canonical = JSON.stringify(payload, Object.keys(payload).sort());
  return createHash('sha256').update(canonical).digest('hex');
}

export function signTollPayload(payload: Record<string, unknown>): {
  payloadHash: string;
  signature: string;
} {
  const canonical = JSON.stringify(payload, Object.keys(payload).sort());
  const payloadHash = createHash('sha256').update(canonical).digest('hex');
  const signature = createHmac('sha256', getSigningSecret())
    .update(canonical)
    .digest('hex');
  return { payloadHash, signature };
}

export function verifySignedTollEvent(event: SignedTollEvent): boolean {
  const corePayload = {
    corridor_id: event.corridor_id,
    created_at: event.created_at,
    entry_chainage_km: event.entry_chainage_km,
    event_id: event.event_id,
    event_type: event.event_type,
    exit_chainage_km: event.exit_chainage_km,
    idempotency_key: event.idempotency_key,
    non_tollable_distance_km: event.non_tollable_distance_km,
    session_id: event.session_id,
    tariff_per_km_inr: event.tariff_per_km_inr,
    total_toll_inr: event.total_toll_inr,
    vehicle_category: event.vehicle_category,
    vehicle_id: event.vehicle_id,
    verified_tollable_distance_km: event.verified_tollable_distance_km,
  };
  const { payloadHash, signature } = signTollPayload(corePayload);
  return payloadHash === event.payload_hash && signature === event.signature_hmac_sha256;
}

export function getCategoryMultiplier(category: VehicleCategory): number {
  switch (category) {
    case 'LMV_CAR':
      return 1.0;
    case 'LCV':
      return 1.6;
    case 'BUS_TRUCK_2AXLE':
      return 2.1;
    case 'HEAVY_3AXLE':
      return 2.8;
    case 'MULTI_AXLE':
      return 3.4;
    default:
      return 1.0;
  }
}

export class PaymentEngineService {
  constructor(private store: TollDatabaseStore) {}

  /**
   * Generates or retrieves an idempotent cryptographically signed toll event from verified session state.
   */
  public generateSignedTollEvent(params: {
    session: TollSegmentSession;
    corridor: CorridorConfig;
    eventType: 'VIRTUAL_ENDPOINT_REACHED' | 'HIGHWAY_EXIT_CLOSED' | 'MANUAL_CLOSE';
    idempotencyKey: string;
  }): SignedTollEvent {
    const existing = this.store.getTollEventByIdempotency(params.idempotencyKey);
    if (existing) {
      return existing;
    }

    const verifiedDistanceKm = Number(params.session.tollable_distance_km.toFixed(3));
    const effectiveRate = Number(
      (
        params.corridor.tariff_per_km_inr *
        getCategoryMultiplier(params.session.vehicle_category)
      ).toFixed(4)
    );
    const calculatedTollInr = Number((verifiedDistanceKm * effectiveRate).toFixed(2));
    const createdAt = new Date().toISOString();
    const eventId = `te_${randomUUID().slice(0, 12)}`;

    const corePayload = {
      corridor_id: params.corridor.corridor_id,
      created_at: createdAt,
      entry_chainage_km: Number((params.session.entry_chainage_km ?? 0).toFixed(3)),
      event_id: eventId,
      event_type: params.eventType,
      exit_chainage_km: Number((params.session.current_chainage_km ?? verifiedDistanceKm).toFixed(3)),
      idempotency_key: params.idempotencyKey,
      non_tollable_distance_km: Number(params.session.non_tollable_distance_km.toFixed(3)),
      session_id: params.session.session_id,
      tariff_per_km_inr: effectiveRate,
      total_toll_inr: calculatedTollInr,
      vehicle_category: params.session.vehicle_category,
      vehicle_id: params.session.vehicle_id,
      verified_tollable_distance_km: verifiedDistanceKm,
    };

    const { payloadHash, signature } = signTollPayload(corePayload);

    const signedEvent: SignedTollEvent = {
      ...corePayload,
      payload_hash: payloadHash,
      signature_hmac_sha256: signature,
    };

    const { event } = this.store.insertTollEventIfNew(signedEvent);
    return event;
  }

  /**
   * Idempotent automatic payment settlement. Validates event HMAC signature first.
   */
  public processPayment(params: {
    event: SignedTollEvent;
    paymentMethod?: string;
    simulateFailure?: boolean;
  }): PaymentTransaction {
    if (!verifySignedTollEvent(params.event)) {
      throw new Error(`Signature verification failed for toll event ${params.event.event_id}`);
    }

    const paymentIdempotencyKey = `pay_${params.event.idempotency_key}`;
    const existing = this.store.getPaymentByIdempotency(paymentIdempotencyKey);
    if (existing && existing.status === 'SUCCESS') {
      return existing;
    }

    const now = new Date().toISOString();
    const status: PaymentTransaction['status'] = params.simulateFailure ? 'FAILED' : 'SUCCESS';
    const tx: PaymentTransaction = {
      transaction_id: existing?.transaction_id ?? `tx_${randomUUID().slice(0, 12)}`,
      event_id: params.event.event_id,
      session_id: params.event.session_id,
      vehicle_id: params.event.vehicle_id,
      corridor_id: params.event.corridor_id,
      amount_inr: params.event.total_toll_inr,
      currency: 'INR',
      verified_distance_km: params.event.verified_tollable_distance_km,
      idempotency_key: paymentIdempotencyKey,
      status,
      payment_method: params.paymentMethod ?? 'GNSS-FASTag Sandbox Wallet',
      receipt_number:
        existing?.receipt_number ??
        `RCPT-${params.event.corridor_id.slice(0, 4).toUpperCase()}-${Date.now().toString().slice(-6)}`,
      failure_reason: params.simulateFailure ? 'Simulated gateway authorization decline' : null,
      mode: 'SANDBOX_SIMULATED',
      created_at: existing?.created_at ?? now,
      updated_at: now,
    };

    this.store.upsertPayment(tx);
    return tx;
  }

  public retryFailedPayment(idempotencyKey: string): PaymentTransaction | null {
    const existing = this.store.getPaymentByIdempotency(idempotencyKey);
    if (!existing) return null;
    if (existing.status === 'SUCCESS') return existing;
    const updated: PaymentTransaction = {
      ...existing,
      status: 'SUCCESS',
      failure_reason: null,
      updated_at: new Date().toISOString(),
    };
    this.store.upsertPayment(updated);
    return updated;
  }
}
