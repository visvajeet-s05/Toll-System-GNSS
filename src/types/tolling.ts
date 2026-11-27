export type SimulationPhase = 'startup' | 'highway' | 'privacy' | 'tamper' | 'scale';

export type SimulationScenario =
  | 'normal'
  | 'tunnel_entry'
  | 'tunnel_exit'
  | 'tamper'
  | 'corridor'
  | 'service_exit'
  | 'service_only';

export type TamperMode = 'none' | 'antenna' | 'power' | 'casing';

export type TimeOfDay = 'daylight' | 'golden' | 'night';

export type CameraPreset = 'follow' | 'cockpit' | 'obu' | 'orbital' | 'aerial' | 'tunnel';

export type DriveControlMode = 'autopilot' | 'manual';

export interface LatLngLiteral {
  lat: number;
  lng: number;
}

export interface CorridorCheckpoint {
  id: string;
  label: string;
  position: LatLngLiteral;
  kind: 'entry' | 'tunnel' | 'v2x' | 'exit';
  gnssQuality: string;
  detail: string;
}

export interface HighwayCorridor {
  id: string;
  code: string;
  name: string;
  hindiName: string;
  originLabel: string;
  destinationLabel: string;
  origin: LatLngLiteral;
  destination: LatLngLiteral;
  center: LatLngLiteral;
  zoom: number;
  tariffPerKmInr: number;
  lengthKm: number;
  hasTunnelSection: boolean;
  tunnelName?: string;
  v2xCoveragePercent: number;
  checkpoints: CorridorCheckpoint[];
}

export interface TelemetrySnapshot {
  phase: SimulationPhase;
  scenario: SimulationScenario;
  vehicleId: string;
  vehicleModel: string;
  speedKmh: number;
  tolledDistanceKm: number;
  distanceTravelledKm: number;
  calculatedFeeInr: number;
  tollAmountInr: number;
  anonymousToken: string;
  highwayName: string;
  highwayCode: string;
  gnssStatus:
    | 'Locked (RTK Fix)'
    | 'Simulated GNSS Fix'
    | 'Simulated Fix'
    | '3D DGPS Fix'
    | 'Degraded'
    | 'Occluded (IMU Dead Reckoning)'
    | 'Tamper Occluded';
  navicStatus:
    | 'L5 Carrier Lock'
    | 'Simulated L5 Lock'
    | 'S-Band Dual-Lock'
    | 'Signal Attenuated'
    | 'Signal Occluded'
    | 'Tamper Cut';
  obuStatus: 'Operational (Enclave Active)' | 'IMU Fallback Active' | 'Tamper Alarm' | 'Encrypted Vault Active';
  gnssConstellations: string[];
  gnssAccuracyMeters: number;
  gnssHdop: number;
  gnssSatellitesLocked: number;
  navicSatellitesLocked: number;
  gpsSatellitesLocked: number;
  inTunnel: boolean;
  deadReckoningActive: boolean;
  imuAx: number;
  imuAy: number;
  imuYawRate: number;
  v2xLinkMode: '5G Uu + PC5' | '5G PC5 Sidelink' | '5G Priority Alert';
  v2xLatencyMs: number;
  v2xJitterMs: number;
  v2xPacketsSent: number;
  obuSignalDbm: number;
  obuSnrDb: number;
  heartbeatStatus: 'Healthy' | 'Suspicious' | 'Tamper Alert';
  backupBatteryPercent: number;
  tamperMode: TamperMode;
  mapMatchConfidence: number;
  geofenceStatus: 'Outside Corridor' | 'Entry Detected' | 'Active Toll Zone' | 'Exit Reconciled';
  settlementState: 'Active Session' | 'Local Vault Locked' | 'Encrypted Packet Sent' | 'RC Flagged';
  driveMode: DriveControlMode;
  laneLabel: string;
  steeringDeg: number;
  brakeActive: boolean;
  gpsPosition: LatLngLiteral;
  altitudeM: number;
  headingDeg: number;
  nonTollableDistanceKm?: number;
  tollTrackingActive?: boolean;
  roadClassification?: string;
  tollState?: string;
  paymentStatus?: string;
  receiptNumber?: string | null;
}
