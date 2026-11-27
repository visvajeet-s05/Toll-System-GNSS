import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Compass,
  Cpu,
  Gauge,
  Lock,
  Radio,
  RotateCcw,
  Satellite,
  ShieldAlert,
  ShieldCheck,
  Signal,
} from 'lucide-react';
import { HighwayCorridor, TelemetrySnapshot } from '../types/tolling';

interface TelemetryHudProps {
  corridor: HighwayCorridor;
  telemetry: TelemetrySnapshot;
}

export const TelemetryHud: React.FC<TelemetryHudProps> = ({ corridor, telemetry }) => {
  const [expanded, setExpanded] = useState(true);
  const [activeTab, setActiveTab] = useState<'gnss' | 'imu' | 'obu'>('gnss');

  const isTampered = telemetry.tamperMode !== 'none';
  const isDeadReckoning = telemetry.deadReckoningActive;

  const statusBorderTone = isTampered
    ? 'border-red-500/50 shadow-red-950/30'
    : isDeadReckoning
    ? 'border-amber-500/50 shadow-amber-950/30'
    : 'border-cyan-500/35 shadow-cyan-950/20';

  const gnssBadgeTone = isTampered
    ? 'bg-red-950/80 text-red-300 border-red-500/40'
    : isDeadReckoning
    ? 'bg-amber-950/80 text-amber-300 border-amber-500/40'
    : 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40';

  const navicBadgeTone = isTampered
    ? 'bg-red-950/80 text-red-300 border-red-500/40'
    : isDeadReckoning
    ? 'bg-amber-950/80 text-amber-300 border-amber-500/40'
    : 'bg-cyan-950/80 text-cyan-300 border-cyan-500/40';

  return (
    <aside
      aria-label="Professional GNSS Telemetry & Research Digital Twin Panel"
      className={`pointer-events-auto absolute top-3 left-4 md:left-5 z-20 w-[356px] xl:w-[384px] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-330px)] flex flex-col overflow-hidden rounded-2xl border bg-[#080D16]/90 shadow-2xl backdrop-blur-xl transition-all ${statusBorderTone}`}
    >
      {/* 1. Header with Vehicle ID and Operational Status */}
      <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-[11px] font-bold text-cyan-300 px-1.5 py-0.5 rounded bg-cyan-950/80 border border-cyan-500/30 shrink-0">
              {telemetry.vehicleId}
            </span>
            <span className="text-[10px] uppercase tracking-wider text-slate-300 font-medium truncate">
              {telemetry.vehicleModel}
            </span>
            <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-800/90 text-slate-400 font-mono shrink-0">
              SIM
            </span>
          </div>
          <p className="font-display text-xs font-semibold text-white mt-1 truncate">
            {corridor.name}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono text-sm font-bold text-white px-2.5 py-1 rounded-md bg-slate-800/90 border border-white/10">
            {telemetry.speedKmh} <span className="text-[10px] font-normal text-slate-400">km/h</span>
          </span>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            title={expanded ? 'Minimize Telemetry' : 'Expand Telemetry'}
          >
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* 2. Mandatory Core Specification Telemetry Strip */}
      <div className="px-4 py-2.5 bg-slate-950/60 border-b border-white/8 grid grid-cols-3 gap-2.5 text-[11px]">
        {/* GNSS Status */}
        <div className="min-w-0">
          <span className="block text-[9px] uppercase tracking-wider text-slate-400">GNSS Status</span>
          <span className={`inline-block font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded border mt-0.5 truncate max-w-full ${gnssBadgeTone}`}>
            {telemetry.gnssStatus}
          </span>
        </div>

        {/* NavIC Status */}
        <div className="min-w-0">
          <span className="block text-[9px] uppercase tracking-wider text-slate-400">NavIC Status</span>
          <span className={`inline-block font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded border mt-0.5 truncate max-w-full ${navicBadgeTone}`}>
            {telemetry.navicStatus}
          </span>
        </div>

        {/* OBU Status */}
        <div className="min-w-0">
          <span className="block text-[9px] uppercase tracking-wider text-slate-400">OBU Status</span>
          <span className="font-mono text-[10px] font-semibold text-white block mt-0.5 truncate">
            {telemetry.obuStatus}
          </span>
        </div>

        {/* Tollable Distance */}
        <div>
          <span className="block text-[9px] uppercase tracking-wider text-slate-400">
            Tollable Distance{' '}
            <span
              className={`ml-1 px-1 py-0.2 rounded font-mono text-[8px] ${
                telemetry.tollTrackingActive === false
                  ? 'bg-slate-700 text-slate-300'
                  : 'bg-emerald-500/20 text-emerald-300'
              }`}
            >
              {telemetry.tollTrackingActive === false ? 'STOPPED' : 'ACTIVE'}
            </span>
          </span>
          <span className="font-mono text-xs font-semibold text-white">
            {telemetry.distanceTravelledKm.toFixed(2)} km
            {typeof telemetry.nonTollableDistanceKm === 'number' &&
              telemetry.nonTollableDistanceKm > 0 && (
                <span className="block text-[9px] text-slate-400 font-normal">
                  Non-Toll Free: {telemetry.nonTollableDistanceKm.toFixed(2)} km
                </span>
              )}
          </span>
        </div>

        {/* Toll Amount */}
        <div>
          <span className="block text-[9px] uppercase tracking-wider text-slate-400">Toll Amount</span>
          <span className="font-mono text-xs font-semibold text-emerald-400">
            ₹{telemetry.tollAmountInr.toFixed(2)}{' '}
            <span className="text-[9px] text-slate-400 font-normal">(@₹{corridor.tariffPerKmInr}/km)</span>
            {telemetry.roadClassification && (
              <span className="block text-[9px] font-mono text-cyan-300">
                {telemetry.roadClassification}
              </span>
            )}
          </span>
        </div>

        {/* Coordinates */}
        <div className="min-w-0">
          <span className="block text-[9px] uppercase tracking-wider text-slate-400">Coordinates (WGS-84)</span>
          <span className="font-mono text-[10px] text-cyan-300 block truncate">
            {telemetry.gpsPosition.lat.toFixed(4)}°N, {telemetry.gpsPosition.lng.toFixed(4)}°E
          </span>
        </div>
      </div>

      {expanded && (
        <div className="p-4 space-y-3.5 text-xs overflow-y-auto flex-1">
          {/* Sub-Panel Tabs: GNSS / IMU / OBU */}
          <div className="flex items-center gap-1 bg-slate-900/80 p-1 rounded-lg border border-white/8 text-[11px]">
            <button
              type="button"
              onClick={() => setActiveTab('gnss')}
              className={`flex-1 py-1 rounded-md font-medium transition-colors ${
                activeTab === 'gnss'
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              GNSS &amp; NavIC
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('imu')}
              className={`flex-1 py-1 rounded-md font-medium transition-colors ${
                activeTab === 'imu'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              IMU Dead-Reckoning
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('obu')}
              className={`flex-1 py-1 rounded-md font-medium transition-colors ${
                activeTab === 'obu'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              OBU Vault &amp; V2X
            </button>
          </div>

          {/* TAB 1: GNSS & NavIC Constellations */}
          {activeTab === 'gnss' && (
            <div className="space-y-2.5">
              <div className="rounded-lg bg-slate-900/70 border border-white/8 p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400 flex items-center gap-1.5">
                    <Satellite className="w-3.5 h-3.5 text-cyan-400" />
                    Multi-Constellation Satellite Lock
                  </span>
                  <span className="font-mono font-semibold text-white">
                    {telemetry.gnssSatellitesLocked} Satellites
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px] pt-1 border-t border-white/8">
                  <div>
                    <span className="text-slate-500 block text-[10px]">NavIC (IRNSS L5/S)</span>
                    <span className="font-mono text-cyan-300 font-semibold">
                      {telemetry.navicSatellitesLocked} Sats Locked
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">GPS (L1/L5)</span>
                    <span className="font-mono text-sky-300 font-semibold">
                      {telemetry.gpsSatellitesLocked} Sats Locked
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">Horizontal Dilution (HDOP)</span>
                    <span className="font-mono text-white font-semibold">
                      {telemetry.gnssHdop.toFixed(2)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">Position Error (CEP 95%)</span>
                    <span className="font-mono text-emerald-400 font-semibold">
                      ±{telemetry.gnssAccuracyMeters.toFixed(1)} m
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-white/8">
                  <span>GIS Map-Match Snapping:</span>
                  <span className="font-mono text-cyan-300 font-semibold">
                    {telemetry.mapMatchConfidence.toFixed(1)}% ({telemetry.laneLabel})
                  </span>
                </div>
              </div>

              {/* Carrier-to-Noise Ratio (C/N0) Indicator */}
              <div className="rounded-lg bg-slate-900/70 border border-white/8 px-3 py-2 flex items-center justify-between text-[11px]">
                <div className="flex items-center gap-2">
                  <Signal className="w-3.5 h-3.5 text-cyan-400" />
                  <div>
                    <span className="text-[10px] text-slate-400 block uppercase">NavIC L5 Carrier C/N₀</span>
                    <span className="font-mono font-semibold text-white">{telemetry.obuSnrDb.toFixed(1)} dB-Hz</span>
                  </div>
                </div>
                <span className="font-mono text-[10px] text-slate-400">
                  RF {telemetry.obuSignalDbm} dBm
                </span>
              </div>
            </div>
          )}

          {/* TAB 2: IMU Dead-Reckoning & Extended Kalman Filter (EKF) */}
          {activeTab === 'imu' && (
            <div className="rounded-lg bg-slate-900/70 border border-white/8 p-3 space-y-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400 flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-amber-400" />
                  Inertial Measurement Unit (6-Axis)
                </span>
                <span
                  className={`font-mono text-[10px] px-2 py-0.5 rounded font-semibold ${
                    isDeadReckoning ? 'bg-amber-950 text-amber-300 border border-amber-500/40' : 'text-slate-400'
                  }`}
                >
                  {isDeadReckoning ? 'EKF Active (Tunnel)' : 'Standby / Fused'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-[10px] font-mono pt-1 border-t border-white/8">
                <div className="bg-slate-950/60 p-2 rounded border border-white/6">
                  <span className="text-slate-400 block text-[9px]">Ax (Longitudinal)</span>
                  <span className="text-white font-semibold text-xs">{telemetry.imuAx} m/s²</span>
                </div>
                <div className="bg-slate-950/60 p-2 rounded border border-white/6">
                  <span className="text-slate-400 block text-[9px]">Ay (Lateral)</span>
                  <span className="text-white font-semibold text-xs">{telemetry.imuAy} m/s²</span>
                </div>
                <div className="bg-slate-950/60 p-2 rounded border border-white/6">
                  <span className="text-slate-400 block text-[9px]">Yaw Rate (ωz)</span>
                  <span className="text-white font-semibold text-xs">{telemetry.imuYawRate}°/s</span>
                </div>
              </div>

              <div className="text-[10px] text-slate-400 space-y-1 pt-1 border-t border-white/8">
                <p>
                  <strong className="text-slate-300">Tunnel Navigation:</strong> During GNSS signal attenuation,
                  an onboard Extended Kalman Filter combines wheel odometry ticks with 6-DOF inertial dead-reckoning
                  to prevent distance loss.
                </p>
                <p className="text-emerald-400 font-mono">
                  Drift Compensation: Automatic Zero Velocity Update (ZUPT) + Map Snapping
                </p>
              </div>
            </div>
          )}

          {/* TAB 3: OBU Cryptographic Privacy Vault & 5G V2X Telemetry */}
          {activeTab === 'obu' && (
            <div className="rounded-lg bg-slate-900/70 border border-white/8 p-3 space-y-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-emerald-400" />
                  Privacy-First Tolling Enclave
                </span>
                <span className="font-mono text-[10px] text-emerald-300 bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-500/30">
                  Zero Data Leakage
                </span>
              </div>

              <div className="space-y-1.5 pt-1 border-t border-white/8 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Anonymous Session Token:</span>
                  <span className="font-mono text-cyan-300 font-bold">{telemetry.anonymousToken}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">5G V2X Link Protocol:</span>
                  <span className="font-mono text-white">{telemetry.v2xLinkMode}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">V2X Round-Trip Latency:</span>
                  <span className="font-mono text-emerald-400">
                    {telemetry.v2xLatencyMs} ms (±{telemetry.v2xJitterMs} ms)
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">OBU Backup Battery (LiFePO4):</span>
                  <span className="font-mono text-white">{telemetry.backupBatteryPercent}%</span>
                </div>
              </div>

              <div className="p-2 rounded bg-slate-950/80 border border-white/6 text-[10px] text-slate-400">
                <span className="text-slate-300 font-semibold block mb-0.5">Privacy Architecture:</span>
                Continuous GPS tracks never leave the vehicle OBU. Only cryptographic proof-of-distance
                and anonymized toll fee are sent to central billing upon highway exit.
              </div>
            </div>
          )}

          {/* Tamper Alert Warning Notification */}
          {isTampered && (
            <div className="rounded-lg bg-red-950/90 border border-red-500/50 p-2.5 text-[11px] text-red-200 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-red-300">
                  {telemetry.tamperMode === 'antenna'
                    ? 'SECURITY EVENT: Antenna Disconnection / RF Shielding'
                    : telemetry.tamperMode === 'power'
                    ? 'SECURITY EVENT: Main Battery Cut — Running on Internal Backup'
                    : 'SECURITY EVENT: Casing Breach Detected'}
                </p>
                <p className="text-red-200/80 mt-0.5 text-[10px]">
                  ECDSA-signed Tamper Notification dispatched to NHAI Central Enforcement server. Vehicle RC flagged.
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  );
};
