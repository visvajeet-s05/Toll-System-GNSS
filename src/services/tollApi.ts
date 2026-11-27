import type {
  CorridorConfig,
  PaymentTransaction,
  PolylinePoint,
  RoadSegment,
  SecurityEvent,
  SignedTollEvent,
  TelemetryInput,
  TelemetryUpdateResponse,
  TollSegmentSession,
} from '../types/tollEngine';

export type DemoScenarioKind =
  | 'full_60km_and_exit'
  | 'early_exit_42km'
  | 'parallel_service_road'
  | 'overpass_crossing'
  | 'exit_and_reentry';

export interface DemoTracePoint {
  lat: number;
  lng: number;
  heading_deg: number;
  speed_kmh: number;
  accuracy_m: number;
  expected_road: string;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`API ${res.status} (${url}): ${text}`);
  }
  return (await res.json()) as T;
}

export async function fetchCorridors(): Promise<CorridorConfig[]> {
  const data = await requestJson<{ corridors: CorridorConfig[] }>('/api/corridors');
  return data.corridors;
}

export async function fetchCorridorNetwork(
  corridorId: string
): Promise<{ corridor: CorridorConfig; segments: RoadSegment[] }> {
  return requestJson<{ corridor: CorridorConfig; segments: RoadSegment[] }>(
    `/api/corridors/${encodeURIComponent(corridorId)}`
  );
}

export async function updateCorridorConfig(
  corridorId: string,
  patch: Partial<Pick<CorridorConfig, 'active' | 'tariff_per_km_inr' | 'virtual_endpoint_chainage_km' | 'name'>>
): Promise<CorridorConfig> {
  const data = await requestJson<{ corridor: CorridorConfig }>(
    `/api/corridors/${encodeURIComponent(corridorId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }
  );
  return data.corridor;
}

export async function updateSegmentConfig(
  segmentId: string,
  patch: Partial<Pick<RoadSegment, 'is_tollable' | 'data_validation_status' | 'tariff_per_km_inr'>>
): Promise<RoadSegment> {
  const data = await requestJson<{ segment: RoadSegment }>(
    `/api/segments/${encodeURIComponent(segmentId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }
  );
  return data.segment;
}

export async function sendTelemetryUpdate(
  input: TelemetryInput & { autoSettleOnEndpoint?: boolean; simulatePaymentFailure?: boolean }
): Promise<TelemetryUpdateResponse> {
  return requestJson<TelemetryUpdateResponse>('/api/telemetry/update', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function closeTollSession(
  sessionId: string,
  eventType: 'VIRTUAL_ENDPOINT_REACHED' | 'HIGHWAY_EXIT_CLOSED' | 'MANUAL_CLOSE' = 'HIGHWAY_EXIT_CLOSED'
): Promise<{
  session: TollSegmentSession;
  event: SignedTollEvent | null;
  payment: PaymentTransaction | null;
}> {
  return requestJson(`/api/sessions/${encodeURIComponent(sessionId)}/close`, {
    method: 'POST',
    body: JSON.stringify({ eventType }),
  });
}

export async function fetchSessionAudit(sessionId: string): Promise<{
  session: TollSegmentSession;
  events: SignedTollEvent[];
  payments: PaymentTransaction[];
  security_events: SecurityEvent[];
}> {
  return requestJson(`/api/sessions/${encodeURIComponent(sessionId)}`);
}

export async function fetchAllAuditRecords(): Promise<{
  events: SignedTollEvent[];
  payments: PaymentTransaction[];
  security_events: SecurityEvent[];
}> {
  const [ev, pay, sec] = await Promise.all([
    requestJson<{ events: SignedTollEvent[] }>('/api/events'),
    requestJson<{ payments: PaymentTransaction[] }>('/api/payments'),
    requestJson<{ security_events: SecurityEvent[] }>('/api/security-events'),
  ]);
  return {
    events: ev.events,
    payments: pay.payments,
    security_events: sec.security_events,
  };
}

export async function fetchDemoScenarioTrace(
  corridorId: string,
  scenario: DemoScenarioKind
): Promise<DemoTracePoint[]> {
  const data = await requestJson<{ trace: DemoTracePoint[] }>('/api/demo/scenario-trace', {
    method: 'POST',
    body: JSON.stringify({ corridor_id: corridorId, scenario }),
  });
  return data.trace;
}

export async function snapPointsServerSide(
  corridorId: string,
  points: PolylinePoint[]
): Promise<{
  mode: string;
  snappedPoints: Array<{ location: PolylinePoint; matchedSegmentId: string | null; isTollable: boolean }>;
  warnings: string[];
}> {
  return requestJson('/api/roads/snap', {
    method: 'POST',
    body: JSON.stringify({ corridor_id: corridorId, points }),
  });
}

export async function resetDemoEngine(): Promise<void> {
  await requestJson('/api/demo/reset', { method: 'POST', body: '{}' });
}
