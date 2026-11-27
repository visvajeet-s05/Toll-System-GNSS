export type RoadClassification =
  | 'TOLLABLE_HIGHWAY'
  | 'NON_TOLLABLE_HIGHWAY'
  | 'SERVICE_ROAD'
  | 'LOCAL_ROAD'
  | 'RESIDENTIAL_ROAD'
  | 'ENTRY_RAMP'
  | 'EXIT_RAMP'
  | 'FLYOVER'
  | 'UNDERPASS'
  | 'CONNECTOR'
  | 'UNKNOWN';

export type TollState =
  | 'IDLE'
  | 'APPROACHING_TOLLABLE_ROAD'
  | 'TOLL_TRACKING_ACTIVE'
  | 'TEMPORARY_POSITION_UNCERTAIN'
  | 'POSSIBLE_HIGHWAY_EXIT'
  | 'NON_TOLLABLE_ROAD'
  | 'TOLL_SECTION_COMPLETED'
  | 'PAYMENT_PENDING'
  | 'PAYMENT_SUCCESS'
  | 'PAYMENT_FAILED'
  | 'DEVICE_TAMPERED';

export type VehicleCategory =
  | 'LMV_CAR'
  | 'LCV'
  | 'BUS_TRUCK_2AXLE'
  | 'HEAVY_3AXLE'
  | 'MULTI_AXLE';

export type MatchDecisionStatus = 'CONFIRMED' | 'UNCERTAIN' | 'NO_MATCH';

export type DirectionOfTravel = 'FORWARD' | 'REVERSE' | 'BIDIRECTIONAL';

export type DataValidationStatus = 'VERIFIED' | 'PENDING_REVIEW' | 'DISABLED';

export type MapSourceType =
  | 'NHAI_VALIDATED'
  | 'OSM_VERIFIED'
  | 'ADMIN_CONFIGURED'
  | 'ROADS_API_ASSISTED';

export interface PolylinePoint {
  lat: number;
  lng: number;
}

export interface RoadSegment {
  segment_id: string;
  corridor_id: string;
  name: string;
  road_classification: RoadClassification;
  is_tollable: boolean;
  polyline: PolylinePoint[];
  start_node_id: string;
  end_node_id: string;
  connected_segment_ids: string[];
  direction_of_travel: DirectionOfTravel;
  bearing_deg: number;
  layer_level: number; // 0 = ground/highway grade, 1 = elevated flyover, -1 = underpass/tunnel
  speed_limit_kmh: number;
  min_speed_kmh: number;
  max_speed_kmh: number;
  lane_count: number;
  road_width_m: number;
  toll_corridor_id: string | null;
  tariff_per_km_inr: number;
  vehicle_category_rules: Partial<Record<VehicleCategory, number>>;
  tariff_reference: string;
  segment_length_km: number;
  start_chainage_km: number;
  end_chainage_km: number;
  map_source: MapSourceType;
  data_validation_status: DataValidationStatus;
  effective_from: string;
  effective_to: string | null;
}

export interface CorridorConfig {
  corridor_id: string;
  name: string;
  code: string;
  active: boolean;
  tariff_per_km_inr: number;
  virtual_endpoint_chainage_km: number;
  entry_coord: PolylinePoint;
  virtual_endpoint_coord: PolylinePoint;
  real_length_note: string;
  updated_at: string;
}

export interface TelemetryInput {
  session_id: string;
  vehicle_id: string;
  vehicle_category?: VehicleCategory;
  corridor_id: string;
  timestamp_ms: number;
  lat: number;
  lng: number;
  heading_deg: number;
  speed_kmh: number;
  accuracy_m: number;
  imu_yaw_rate_dps?: number;
  imu_accel_mps2?: number;
  gnss_satellites?: number;
  gnss_hdop?: number;
  tamper_mode?: 'none' | 'antenna' | 'power' | 'casing';
  source?: 'LIVE_GNSS' | 'SIMULATION' | 'PLAYBACK';
  bypass_roads_api?: boolean;
}

export interface CandidateMatchScore {
  segment_id: string;
  segment_name: string;
  road_classification: RoadClassification;
  is_tollable: boolean;
  position_score: number;
  heading_score: number;
  speed_score: number;
  connectivity_score: number;
  temporal_continuity_score: number;
  sensor_consistency_score: number;
  layer_penalty: number;
  total_score: number;
  perpendicular_distance_m: number;
  heading_diff_deg: number;
  layer_level: number;
}

export interface RoadMatchResult {
  status: MatchDecisionStatus;
  matched_segment: RoadSegment | null;
  classification: RoadClassification;
  is_tollable: boolean;
  confidence: number;
  perpendicular_distance_m: number;
  along_segment_km: number;
  chainage_km: number;
  projected_point: PolylinePoint;
  reason: string;
  candidates: CandidateMatchScore[];
}

export interface SegmentTrailEntry {
  segment_id: string;
  name: string;
  classification: RoadClassification;
  is_tollable: boolean;
  distance_km: number;
  entered_at_ms: number;
}

export interface TollSegmentSession {
  session_id: string;
  vehicle_id: string;
  vehicle_category: VehicleCategory;
  corridor_id: string;
  state: TollState;
  toll_tracking_active: boolean;
  tollable_distance_km: number;
  pending_uncertain_distance_km: number;
  non_tollable_distance_km: number;
  total_distance_km: number;
  tariff_per_km_inr: number;
  calculated_toll_inr: number;
  final_toll_inr: number | null;
  matched_segment_id: string | null;
  matched_segment_name: string | null;
  last_confirmed_tollable_segment_id: string | null;
  matched_classification: RoadClassification;
  match_confidence: number;
  state_reason: string;
  uncertainty_radius_m: number;
  entry_chainage_km: number | null;
  current_chainage_km: number | null;
  current_lat: number;
  current_lng: number;
  current_heading_deg: number;
  current_speed_kmh: number;
  virtual_endpoint_reached: boolean;
  gnss_loss_started_at_ms: number | null;
  exit_candidate_count: number;
  non_tollable_candidate_count: number;
  last_timestamp_ms: number | null;
  last_point: PolylinePoint | null;
  payment_status: 'NONE' | 'PENDING' | 'SUCCESS' | 'FAILED';
  latest_event_id: string | null;
  latest_receipt_id: string | null;
  segment_trail: SegmentTrailEntry[];
  matched_path: PolylinePoint[];
  updated_at_ms: number;
}

export interface SignedTollEvent {
  event_id: string;
  session_id: string;
  vehicle_id: string;
  corridor_id: string;
  event_type: 'VIRTUAL_ENDPOINT_REACHED' | 'HIGHWAY_EXIT_CLOSED' | 'MANUAL_CLOSE';
  entry_chainage_km: number;
  exit_chainage_km: number;
  verified_tollable_distance_km: number;
  non_tollable_distance_km: number;
  tariff_per_km_inr: number;
  vehicle_category: VehicleCategory;
  total_toll_inr: number;
  idempotency_key: string;
  signature_hmac_sha256: string;
  payload_hash: string;
  created_at: string;
}

export interface PaymentTransaction {
  transaction_id: string;
  event_id: string;
  session_id: string;
  vehicle_id: string;
  corridor_id: string;
  amount_inr: number;
  currency: 'INR';
  verified_distance_km: number;
  idempotency_key: string;
  status: 'PENDING' | 'SUCCESS' | 'FAILED';
  payment_method: string;
  receipt_number: string;
  failure_reason: string | null;
  mode: 'SANDBOX_SIMULATED' | 'LIVE_GATEWAY';
  created_at: string;
  updated_at: string;
}

export interface SecurityEvent {
  id: string;
  session_id: string;
  vehicle_id: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  event_code: string;
  message: string;
  metadata_json: string;
  created_at: string;
}

export interface TelemetryUpdateResponse {
  session: TollSegmentSession;
  match: RoadMatchResult;
  distance_delta_km: number;
  tollable_delta_km: number;
  non_tollable_delta_km: number;
  generated_event: SignedTollEvent | null;
  payment: PaymentTransaction | null;
  rejected_jump: boolean;
}
