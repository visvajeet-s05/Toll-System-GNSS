import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  CorridorConfig,
  PaymentTransaction,
  RoadSegment,
  SecurityEvent,
  SignedTollEvent,
  TelemetryInput,
  TollSegmentSession,
} from '../../src/types/tollEngine.ts';

export interface TelemetryLogRecord extends TelemetryInput {
  id: string;
  matched_segment_id: string | null;
  toll_state: string;
  accepted: boolean;
  created_at: string;
}

export class TollDatabaseStore {
  private db: DatabaseSync;

  constructor(dbPath?: string) {
    const resolved = dbPath ?? resolve(process.cwd(), 'server', 'data', 'toll_engine.sqlite');
    if (resolved !== ':memory:') {
      mkdirSync(dirname(resolved), { recursive: true });
    }
    this.db = new DatabaseSync(resolved);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = OFF;');
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS corridors (
        corridor_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        code TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        tariff_per_km_inr REAL NOT NULL,
        virtual_endpoint_chainage_km REAL NOT NULL,
        payload_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS road_segments (
        segment_id TEXT PRIMARY KEY,
        corridor_id TEXT NOT NULL,
        road_classification TEXT NOT NULL,
        is_tollable INTEGER NOT NULL,
        layer_level INTEGER NOT NULL DEFAULT 0,
        data_validation_status TEXT NOT NULL DEFAULT 'VERIFIED',
        payload_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_segments_corridor ON road_segments(corridor_id);

      CREATE TABLE IF NOT EXISTS vehicle_sessions (
        session_id TEXT PRIMARY KEY,
        vehicle_id TEXT NOT NULL,
        corridor_id TEXT NOT NULL,
        state TEXT NOT NULL,
        tollable_distance_km REAL NOT NULL DEFAULT 0,
        non_tollable_distance_km REAL NOT NULL DEFAULT 0,
        calculated_toll_inr REAL NOT NULL DEFAULT 0,
        final_toll_inr REAL,
        payment_status TEXT NOT NULL DEFAULT 'NONE',
        payload_json TEXT NOT NULL,
        updated_at_ms INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS telemetry_logs (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        vehicle_id TEXT NOT NULL,
        timestamp_ms INTEGER NOT NULL,
        lat REAL NOT NULL,
        lng REAL NOT NULL,
        heading_deg REAL NOT NULL,
        speed_kmh REAL NOT NULL,
        accuracy_m REAL NOT NULL,
        matched_segment_id TEXT,
        toll_state TEXT NOT NULL,
        accepted INTEGER NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_telemetry_session ON telemetry_logs(session_id, timestamp_ms);

      CREATE TABLE IF NOT EXISTS toll_events (
        event_id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        vehicle_id TEXT NOT NULL,
        corridor_id TEXT NOT NULL,
        idempotency_key TEXT UNIQUE NOT NULL,
        verified_tollable_distance_km REAL NOT NULL,
        total_toll_inr REAL NOT NULL,
        signature_hmac_sha256 TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS payments (
        transaction_id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        vehicle_id TEXT NOT NULL,
        idempotency_key TEXT UNIQUE NOT NULL,
        amount_inr REAL NOT NULL,
        status TEXT NOT NULL,
        receipt_number TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS security_events (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        vehicle_id TEXT NOT NULL,
        severity TEXT NOT NULL,
        event_code TEXT NOT NULL,
        message TEXT NOT NULL,
        metadata_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
  }

  public close(): void {
    this.db.close();
  }

  public clearRuntimeTables(): void {
    this.db.exec(`
      DELETE FROM telemetry_logs;
      DELETE FROM toll_events;
      DELETE FROM payments;
      DELETE FROM security_events;
      DELETE FROM vehicle_sessions;
    `);
  }

  // ---- Corridors ----
  public upsertCorridor(c: CorridorConfig): void {
    const stmt = this.db.prepare(`
      INSERT INTO corridors (
        corridor_id, name, code, active, tariff_per_km_inr,
        virtual_endpoint_chainage_km, payload_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(corridor_id) DO UPDATE SET
        name = excluded.name,
        code = excluded.code,
        active = excluded.active,
        tariff_per_km_inr = excluded.tariff_per_km_inr,
        virtual_endpoint_chainage_km = excluded.virtual_endpoint_chainage_km,
        payload_json = excluded.payload_json,
        updated_at = excluded.updated_at
    `);
    stmt.run(
      c.corridor_id,
      c.name,
      c.code,
      c.active ? 1 : 0,
      c.tariff_per_km_inr,
      c.virtual_endpoint_chainage_km,
      JSON.stringify(c),
      c.updated_at
    );
  }

  public getCorridor(corridorId: string): CorridorConfig | null {
    const row = this.db
      .prepare('SELECT payload_json FROM corridors WHERE corridor_id = ?')
      .get(corridorId) as { payload_json: string } | undefined;
    return row ? (JSON.parse(row.payload_json) as CorridorConfig) : null;
  }

  public listCorridors(): CorridorConfig[] {
    const rows = this.db
      .prepare('SELECT payload_json FROM corridors ORDER BY corridor_id ASC')
      .all() as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as CorridorConfig);
  }

  // ---- Road Segments ----
  public upsertRoadSegment(seg: RoadSegment): void {
    const stmt = this.db.prepare(`
      INSERT INTO road_segments (
        segment_id, corridor_id, road_classification, is_tollable,
        layer_level, data_validation_status, payload_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(segment_id) DO UPDATE SET
        corridor_id = excluded.corridor_id,
        road_classification = excluded.road_classification,
        is_tollable = excluded.is_tollable,
        layer_level = excluded.layer_level,
        data_validation_status = excluded.data_validation_status,
        payload_json = excluded.payload_json
    `);
    stmt.run(
      seg.segment_id,
      seg.corridor_id,
      seg.road_classification,
      seg.is_tollable ? 1 : 0,
      seg.layer_level,
      seg.data_validation_status,
      JSON.stringify(seg)
    );
  }

  public getRoadSegment(segmentId: string): RoadSegment | null {
    const row = this.db
      .prepare('SELECT payload_json FROM road_segments WHERE segment_id = ?')
      .get(segmentId) as { payload_json: string } | undefined;
    return row ? (JSON.parse(row.payload_json) as RoadSegment) : null;
  }

  public listRoadSegments(corridorId?: string): RoadSegment[] {
    const rows = corridorId
      ? (this.db
          .prepare('SELECT payload_json FROM road_segments WHERE corridor_id = ? ORDER BY segment_id ASC')
          .all(corridorId) as Array<{ payload_json: string }>)
      : (this.db
          .prepare('SELECT payload_json FROM road_segments ORDER BY corridor_id ASC, segment_id ASC')
          .all() as Array<{ payload_json: string }>);
    return rows.map((r) => JSON.parse(r.payload_json) as RoadSegment);
  }

  public deleteRoadSegment(segmentId: string): boolean {
    const res = this.db.prepare('DELETE FROM road_segments WHERE segment_id = ?').run(segmentId);
    return Number(res.changes) > 0;
  }

  // ---- Sessions ----
  public upsertSession(session: TollSegmentSession): void {
    const stmt = this.db.prepare(`
      INSERT INTO vehicle_sessions (
        session_id, vehicle_id, corridor_id, state,
        tollable_distance_km, non_tollable_distance_km,
        calculated_toll_inr, final_toll_inr, payment_status,
        payload_json, updated_at_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(session_id) DO UPDATE SET
        state = excluded.state,
        tollable_distance_km = excluded.tollable_distance_km,
        non_tollable_distance_km = excluded.non_tollable_distance_km,
        calculated_toll_inr = excluded.calculated_toll_inr,
        final_toll_inr = excluded.final_toll_inr,
        payment_status = excluded.payment_status,
        payload_json = excluded.payload_json,
        updated_at_ms = excluded.updated_at_ms
    `);
    stmt.run(
      session.session_id,
      session.vehicle_id,
      session.corridor_id,
      session.state,
      session.tollable_distance_km,
      session.non_tollable_distance_km,
      session.calculated_toll_inr,
      session.final_toll_inr,
      session.payment_status,
      JSON.stringify(session),
      session.updated_at_ms
    );
  }

  public getSession(sessionId: string): TollSegmentSession | null {
    const row = this.db
      .prepare('SELECT payload_json FROM vehicle_sessions WHERE session_id = ?')
      .get(sessionId) as { payload_json: string } | undefined;
    return row ? (JSON.parse(row.payload_json) as TollSegmentSession) : null;
  }

  public listSessions(): TollSegmentSession[] {
    const rows = this.db
      .prepare('SELECT payload_json FROM vehicle_sessions ORDER BY updated_at_ms DESC LIMIT 50')
      .all() as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as TollSegmentSession);
  }

  // ---- Telemetry Logs ----
  public insertTelemetryLog(record: TelemetryLogRecord): void {
    this.db
      .prepare(`
        INSERT INTO telemetry_logs (
          id, session_id, vehicle_id, timestamp_ms, lat, lng,
          heading_deg, speed_kmh, accuracy_m, matched_segment_id,
          toll_state, accepted, payload_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        record.id,
        record.session_id,
        record.vehicle_id,
        record.timestamp_ms,
        record.lat,
        record.lng,
        record.heading_deg,
        record.speed_kmh,
        record.accuracy_m,
        record.matched_segment_id,
        record.toll_state,
        record.accepted ? 1 : 0,
        JSON.stringify(record),
        record.created_at
      );
  }

  public listTelemetryLogs(sessionId: string, limit = 100): TelemetryLogRecord[] {
    const rows = this.db
      .prepare('SELECT payload_json FROM telemetry_logs WHERE session_id = ? ORDER BY timestamp_ms DESC LIMIT ?')
      .all(sessionId, limit) as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as TelemetryLogRecord);
  }

  // ---- Toll Events ----
  public insertTollEventIfNew(event: SignedTollEvent): { inserted: boolean; event: SignedTollEvent } {
    const existing = this.getTollEventByIdempotency(event.idempotency_key);
    if (existing) {
      return { inserted: false, event: existing };
    }
    this.db
      .prepare(`
        INSERT INTO toll_events (
          event_id, session_id, vehicle_id, corridor_id, idempotency_key,
          verified_tollable_distance_km, total_toll_inr, signature_hmac_sha256,
          payload_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        event.event_id,
        event.session_id,
        event.vehicle_id,
        event.corridor_id,
        event.idempotency_key,
        event.verified_tollable_distance_km,
        event.total_toll_inr,
        event.signature_hmac_sha256,
        JSON.stringify(event),
        event.created_at
      );
    return { inserted: true, event };
  }

  public getTollEventByIdempotency(idempotencyKey: string): SignedTollEvent | null {
    const row = this.db
      .prepare('SELECT payload_json FROM toll_events WHERE idempotency_key = ?')
      .get(idempotencyKey) as { payload_json: string } | undefined;
    return row ? (JSON.parse(row.payload_json) as SignedTollEvent) : null;
  }

  public getTollEvent(eventId: string): SignedTollEvent | null {
    const row = this.db
      .prepare('SELECT payload_json FROM toll_events WHERE event_id = ?')
      .get(eventId) as { payload_json: string } | undefined;
    return row ? (JSON.parse(row.payload_json) as SignedTollEvent) : null;
  }

  public listTollEvents(sessionId?: string): SignedTollEvent[] {
    const rows = sessionId
      ? (this.db
          .prepare('SELECT payload_json FROM toll_events WHERE session_id = ? ORDER BY created_at DESC')
          .all(sessionId) as Array<{ payload_json: string }>)
      : (this.db
          .prepare('SELECT payload_json FROM toll_events ORDER BY created_at DESC LIMIT 100')
          .all() as Array<{ payload_json: string }>);
    return rows.map((r) => JSON.parse(r.payload_json) as SignedTollEvent);
  }

  // ---- Payments ----
  public upsertPayment(payment: PaymentTransaction): void {
    this.db
      .prepare(`
        INSERT INTO payments (
          transaction_id, event_id, session_id, vehicle_id,
          idempotency_key, amount_inr, status, receipt_number,
          payload_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(idempotency_key) DO UPDATE SET
          status = excluded.status,
          payload_json = excluded.payload_json,
          updated_at = excluded.updated_at
      `)
      .run(
        payment.transaction_id,
        payment.event_id,
        payment.session_id,
        payment.vehicle_id,
        payment.idempotency_key,
        payment.amount_inr,
        payment.status,
        payment.receipt_number,
        JSON.stringify(payment),
        payment.created_at,
        payment.updated_at
      );
  }

  public getPaymentByIdempotency(idempotencyKey: string): PaymentTransaction | null {
    const row = this.db
      .prepare('SELECT payload_json FROM payments WHERE idempotency_key = ?')
      .get(idempotencyKey) as { payload_json: string } | undefined;
    return row ? (JSON.parse(row.payload_json) as PaymentTransaction) : null;
  }

  public listPayments(sessionId?: string): PaymentTransaction[] {
    const rows = sessionId
      ? (this.db
          .prepare('SELECT payload_json FROM payments WHERE session_id = ? ORDER BY created_at DESC')
          .all(sessionId) as Array<{ payload_json: string }>)
      : (this.db
          .prepare('SELECT payload_json FROM payments ORDER BY created_at DESC LIMIT 100')
          .all() as Array<{ payload_json: string }>);
    return rows.map((r) => JSON.parse(r.payload_json) as PaymentTransaction);
  }

  // ---- Security Events ----
  public insertSecurityEvent(ev: SecurityEvent): void {
    this.db
      .prepare(`
        INSERT INTO security_events (
          id, session_id, vehicle_id, severity, event_code,
          message, metadata_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        ev.id,
        ev.session_id,
        ev.vehicle_id,
        ev.severity,
        ev.event_code,
        ev.message,
        ev.metadata_json,
        ev.created_at
      );
  }

  public listSecurityEvents(sessionId?: string): SecurityEvent[] {
    const rows = sessionId
      ? (this.db
          .prepare('SELECT * FROM security_events WHERE session_id = ? ORDER BY created_at DESC')
          .all(sessionId) as unknown as SecurityEvent[])
      : (this.db
          .prepare('SELECT * FROM security_events ORDER BY created_at DESC LIMIT 100')
          .all() as unknown as SecurityEvent[]);
    return rows;
  }
}
