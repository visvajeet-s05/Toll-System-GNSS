import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BatteryWarning,
  Camera,
  ChevronDown,
  ChevronUp,
  Compass,
  Cpu,
  Eye,
  FastForward,
  Gauge,
  Lock,
  Moon,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Route,
  Satellite,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Sunset,
  WifiOff,
} from 'lucide-react';
import {
  ManualDriveInput,
  mountPureGnssScene,
  SceneControlState,
} from '../scene/PureGnssScene';
import {
  CameraPreset,
  DriveControlMode,
  HighwayCorridor,
  SimulationPhase,
  SimulationScenario,
  TamperMode,
  TelemetrySnapshot,
  TimeOfDay,
} from '../types/tolling';
import { TelemetryHud } from './TelemetryHud';
import { SatelliteSyncInset } from './SatelliteSyncInset';

interface HighwayViewport3DProps {
  corridor: HighwayCorridor;
  phase: SimulationPhase;
  onPhaseChange: (phase: SimulationPhase) => void;
  tamperMode: TamperMode;
  onTamperModeChange: (mode: TamperMode) => void;
  timeOfDay: TimeOfDay;
  onTimeOfDayChange: (t: TimeOfDay) => void;
  cameraPreset: CameraPreset;
  onCameraPresetChange: (preset: CameraPreset) => void;
  cutawayActive: boolean;
  onCutawayChange: (val: boolean) => void;
}

const SCENARIO_ITEMS: Array<{
  id: SimulationScenario;
  phase: SimulationPhase;
  label: string;
  badge: string;
  desc: string;
}> = [
  {
    id: 'normal',
    phase: 'highway',
    label: '1. Normal Highway Driving',
    badge: 'Simulated GNSS Fix',
    desc: 'Dual-band NavIC L5 + GPS L1 tracking with real-time distance-based toll calculation',
  },
  {
    id: 'tunnel_entry',
    phase: 'highway',
    label: '2. Tunnel Entry',
    badge: 'IMU Dead-Reckoning',
    desc: 'Aravalli 2.4km tunnel: GNSS occlusion triggering automatic Extended Kalman Filter (EKF) DR',
  },
  {
    id: 'tunnel_exit',
    phase: 'highway',
    label: '3. Tunnel Exit',
    badge: 'GNSS Re-Lock',
    desc: 'Emerging from tunnel: satellite carrier re-acquisition & EKF distance reconciliation',
  },
  {
    id: 'tamper',
    phase: 'tamper',
    label: '4. Anti-Tamper Simulation',
    badge: 'Security Alarm',
    desc: 'Antenna shielding/power cut: instantaneous switch to backup battery & 5G V2X tamper alert',
  },
  {
    id: 'corridor',
    phase: 'privacy',
    label: '5. Toll Corridor Simulation',
    badge: 'Virtual Settlement',
    desc: 'Road-segment matching, continuous tollable tracking & cryptographically signed settlement',
  },
  {
    id: 'service_exit',
    phase: 'privacy',
    label: '6. Exit -> Service Road',
    badge: 'Toll Tracking STOPPED',
    desc: 'Exit bypass ramp onto parallel service road: chargeable distance freezes immediately at 0 km/h delta',
  },
  {
    id: 'service_only',
    phase: 'highway',
    label: '7. Parallel Service Road',
    badge: '₹0.00 Free Travel',
    desc: 'Drive adjacent to highway on non-tollable service road: topology lock prevents false tolling',
  },
];

export const HighwayViewport3D: React.FC<HighwayViewport3DProps> = ({
  corridor,
  phase,
  onPhaseChange,
  tamperMode,
  onTamperModeChange,
  timeOfDay,
  onTimeOfDayChange,
  cameraPreset,
  onCameraPresetChange,
  cutawayActive,
  onCutawayChange,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneApiRef = useRef<ReturnType<typeof mountPureGnssScene> | null>(null);

  const [activeScenario, setActiveScenario] = useState<SimulationScenario>('normal');
  const [playing, setPlaying] = useState(true);
  const [speedMultiplier, setSpeedMultiplier] = useState(1);
  const [driveMode, setDriveMode] = useState<DriveControlMode>('autopilot');
  const [satelliteInsetOpen, setSatelliteInsetOpen] = useState(true);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [activeInput, setActiveInput] = useState<ManualDriveInput>({
    throttle: false,
    brake: false,
    steerLeft: false,
    steerRight: false,
  });

  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>({
    phase,
    scenario: activeScenario,
    vehicleId: 'DL 01 GT 4821',
    vehicleModel: 'VW Virtus GT · Deep Black Pearl',
    speedKmh: 98,
    tolledDistanceKm: 18.4,
    distanceTravelledKm: 18.4,
    calculatedFeeInr: 39.56,
    tollAmountInr: 39.56,
    anonymousToken: 'TKN-8F3A-91C2',
    highwayName: corridor.name,
    highwayCode: corridor.code,
    gnssStatus: 'Simulated Fix',
    navicStatus: 'Simulated L5 Lock',
    obuStatus: 'Operational (Enclave Active)',
    gnssConstellations: ['NavIC L5/S', 'GPS L1/L5', 'Galileo E1', 'GLONASS'],
    gnssAccuracyMeters: 1.6,
    gnssHdop: 0.68,
    gnssSatellitesLocked: 24,
    navicSatellitesLocked: 7,
    gpsSatellitesLocked: 12,
    inTunnel: false,
    deadReckoningActive: false,
    imuAx: 0,
    imuAy: 0,
    imuYawRate: 0,
    v2xLinkMode: '5G Uu + PC5',
    v2xLatencyMs: 4,
    v2xJitterMs: 0.35,
    v2xPacketsSent: 142,
    obuSignalDbm: -66,
    obuSnrDb: 34.6,
    heartbeatStatus: 'Healthy',
    backupBatteryPercent: 100,
    tamperMode: 'none',
    mapMatchConfidence: 99.7,
    geofenceStatus: 'Active Toll Zone',
    settlementState: 'Local Vault Locked',
    driveMode: 'autopilot',
    laneLabel: 'Fast Lane (L1)',
    steeringDeg: 0,
    brakeActive: false,
    gpsPosition: corridor.origin,
    altitudeM: 275,
    headingDeg: 180,
  });

  // Keyboard driving controls (WASD / Arrows)
  useEffect(() => {
    const updateKey = (key: string, pressed: boolean) => {
      const k = key.toLowerCase();
      let patch: Partial<ManualDriveInput> | null = null;
      if (k === 'w' || key === 'ArrowUp') patch = { throttle: pressed };
      else if (k === 's' || key === 'ArrowDown') patch = { brake: pressed };
      else if (k === 'a' || key === 'ArrowLeft') patch = { steerLeft: pressed };
      else if (k === 'd' || key === 'ArrowRight') patch = { steerRight: pressed };

      if (patch) {
        if (pressed) {
          setDriveMode('manual');
        }
        setActiveInput((prev) => {
          const next = { ...prev, ...patch };
          sceneApiRef.current?.setManualInput(next);
          return next;
        });
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
        return;
      }
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
      }
      updateKey(e.key, true);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      updateKey(e.key, false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // Initialize Three.js scene
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const initial: SceneControlState = {
      phase,
      scenario: activeScenario,
      tamperMode,
      timeOfDay,
      cameraPreset,
      cutawayActive,
      playing: true,
      speedMultiplier: 1,
      driveMode,
      corridor,
    };

    const api = mountPureGnssScene(container, initial, (snap) => {
      setTelemetry(snap);
    });
    sceneApiRef.current = api;

    const canvas = container.querySelector('canvas');
    const onLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onRestored = () => {
      setContextLost(false);
    };
    canvas?.addEventListener('webglcontextlost', onLost);
    canvas?.addEventListener('webglcontextrestored', onRestored);

    return () => {
      canvas?.removeEventListener('webglcontextlost', onLost);
      canvas?.removeEventListener('webglcontextrestored', onRestored);
      api.dispose();
      sceneApiRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync state to scene
  useEffect(() => {
    sceneApiRef.current?.applyState({
      phase,
      scenario: activeScenario,
      tamperMode,
      timeOfDay,
      cameraPreset,
      cutawayActive,
      playing,
      speedMultiplier,
      driveMode,
      corridor,
    });
  }, [
    phase,
    activeScenario,
    tamperMode,
    timeOfDay,
    cameraPreset,
    cutawayActive,
    playing,
    speedMultiplier,
    driveMode,
    corridor,
  ]);

  const handleSelectScenario = (sc: SimulationScenario) => {
    setActiveScenario(sc);
    const target = SCENARIO_ITEMS.find((s) => s.id === sc);
    if (!target) return;

    onPhaseChange(target.phase);

    if (sc === 'tamper') {
      onTamperModeChange('antenna');
      onCutawayChange(true);
      onCameraPresetChange('obu');
    } else if (sc === 'tunnel_entry') {
      onTamperModeChange('none');
      onCutawayChange(false);
      onCameraPresetChange('follow');
      sceneApiRef.current?.jumpToTunnel();
    } else if (sc === 'tunnel_exit') {
      onTamperModeChange('none');
      onCutawayChange(false);
      onCameraPresetChange('follow');
      sceneApiRef.current?.jumpToTunnelExit();
    } else if (sc === 'corridor') {
      onTamperModeChange('none');
      onCutawayChange(false);
      onCameraPresetChange('follow');
    } else {
      onTamperModeChange('none');
      onCutawayChange(false);
      onCameraPresetChange('follow');
    }
  };

  const holdDriveControl = (field: keyof ManualDriveInput, active: boolean) => {
    if (active) setDriveMode('manual');
    setActiveInput((prev) => {
      const next = { ...prev, [field]: active };
      sceneApiRef.current?.setManualInput(next);
      return next;
    });
  };

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#070A0F]">
      {/* 3D WebGL Canvas */}
      <div ref={mountRef} className="w-full h-full" />

      {contextLost && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#070A0F]/95 text-slate-200">
          <div className="text-center space-y-2 max-w-md px-6">
            <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto" />
            <p className="font-display text-lg font-semibold">WebGL Context Restoring</p>
            <p className="text-sm text-slate-400">Reinitializing hardware shaders...</p>
          </div>
        </div>
      )}

      {/* Professional Telemetry Panel (Left Side) */}
      <TelemetryHud corridor={corridor} telemetry={telemetry} />

      {/* Google Maps Satellite Feed Inset (Right Side) */}
      {satelliteInsetOpen ? (
        <SatelliteSyncInset
          corridor={corridor}
          vehiclePosition={telemetry.gpsPosition}
          headingDeg={telemetry.headingDeg}
          speedKmh={telemetry.speedKmh}
          inTunnel={telemetry.inTunnel}
          onClose={() => setSatelliteInsetOpen(false)}
        />
      ) : (
        <div className="pointer-events-auto hidden lg:flex items-center gap-3 absolute top-3 right-6 z-10 px-3 py-1.5 rounded-lg bg-[#090D14]/94 border border-white/10 text-xs text-slate-300 shadow-xl">
          <span className="flex items-center gap-1.5 text-cyan-400 font-medium">
            <Satellite className="w-3.5 h-3.5" />
            <span>Simulated GNSS / NavIC</span>
          </span>
          <button
            type="button"
            onClick={() => setSatelliteInsetOpen(true)}
            className="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 hover:bg-cyan-500/30 font-medium text-[11px]"
          >
            Show Satellite Map Inset
          </button>
        </div>
      )}

      {/* Manual Drive Controls (On-Screen WASD) */}
      {driveMode === 'manual' && phase !== 'startup' && (
        <div
          className={`pointer-events-auto absolute right-6 z-10 rounded-xl border border-cyan-500/40 bg-[#090D14]/95 p-3.5 shadow-2xl space-y-2 backdrop-blur-md ${
            satelliteInsetOpen ? 'top-[252px]' : 'top-14'
          }`}
        >
          <div className="flex items-center justify-between gap-4 text-xs">
            <span className="font-semibold text-cyan-300">Manual Driving Mode</span>
            <span className="font-mono text-slate-400">
              Steer {telemetry.steeringDeg > 0 ? `+${telemetry.steeringDeg}` : telemetry.steeringDeg}°
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 w-[156px] mx-auto">
            <div />
            <button
              type="button"
              onMouseDown={() => holdDriveControl('throttle', true)}
              onMouseUp={() => holdDriveControl('throttle', false)}
              onMouseLeave={() => holdDriveControl('throttle', false)}
              onTouchStart={() => holdDriveControl('throttle', true)}
              onTouchEnd={() => holdDriveControl('throttle', false)}
              className={`h-9 rounded-lg border flex items-center justify-center transition-colors ${
                activeInput.throttle
                  ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                  : 'bg-slate-800/90 text-slate-200 border-white/10 hover:bg-slate-700'
              }`}
              title="Accelerate (W / Up Arrow)"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
            <div />
            <button
              type="button"
              onMouseDown={() => holdDriveControl('steerLeft', true)}
              onMouseUp={() => holdDriveControl('steerLeft', false)}
              onMouseLeave={() => holdDriveControl('steerLeft', false)}
              onTouchStart={() => holdDriveControl('steerLeft', true)}
              onTouchEnd={() => holdDriveControl('steerLeft', false)}
              className={`h-9 rounded-lg border flex items-center justify-center transition-colors ${
                activeInput.steerLeft
                  ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                  : 'bg-slate-800/90 text-slate-200 border-white/10 hover:bg-slate-700'
              }`}
              title="Steer Left (A / Left Arrow)"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onMouseDown={() => holdDriveControl('brake', true)}
              onMouseUp={() => holdDriveControl('brake', false)}
              onMouseLeave={() => holdDriveControl('brake', false)}
              onTouchStart={() => holdDriveControl('brake', true)}
              onTouchEnd={() => holdDriveControl('brake', false)}
              className={`h-9 rounded-lg border flex items-center justify-center transition-colors ${
                activeInput.brake
                  ? 'bg-red-500 text-white border-red-400'
                  : 'bg-slate-800/90 text-slate-200 border-white/10 hover:bg-slate-700'
              }`}
              title="Brake (S / Down Arrow)"
            >
              <ArrowDown className="w-4 h-4" />
            </button>
            <button
              type="button"
              onMouseDown={() => holdDriveControl('steerRight', true)}
              onMouseUp={() => holdDriveControl('steerRight', false)}
              onMouseLeave={() => holdDriveControl('steerRight', false)}
              onTouchStart={() => holdDriveControl('steerRight', true)}
              onTouchEnd={() => holdDriveControl('steerRight', false)}
              className={`h-9 rounded-lg border flex items-center justify-center transition-colors ${
                activeInput.steerRight
                  ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                  : 'bg-slate-800/90 text-slate-200 border-white/10 hover:bg-slate-700'
              }`}
              title="Steer Right (D / Right Arrow)"
            >
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Professional Simulation Control Deck (Bottom Dock) */}
      <div
        className={`pointer-events-auto fixed bottom-3 left-1/2 -translate-x-1/2 z-20 w-[min(1280px,97vw)] transition-transform duration-200 ${
          dockCollapsed ? 'translate-y-[calc(100%-28px)]' : 'translate-y-0'
        }`}
      >
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className="flex items-center gap-2 px-4 py-1.5 rounded-t-xl border border-b-0 border-white/15 bg-[#090D14]/96 text-xs font-semibold text-slate-300 hover:text-white transition-colors shadow-lg"
            title="Toggle Control Dock (Hotkey: H)"
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="w-3.5 h-3.5 text-cyan-400" />
                <span>Show Research Simulation Modes &amp; Controls (H)</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5 text-cyan-400" />
                <span>Hide Controls (H)</span>
              </>
            )}
          </button>
        </div>

        <div className="rounded-2xl border border-white/12 bg-[#090D14]/96 p-3.5 shadow-2xl backdrop-blur-md space-y-3">
          {/* Row 1: Core 5 Research Simulation Demonstration Scenarios */}
          <div>
            <div className="flex items-center justify-between text-xs text-slate-400 mb-1.5 px-1">
              <span className="font-semibold text-slate-200 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                <Route className="w-3.5 h-3.5 text-cyan-400" />
                Autonomous GNSS Road-Segment Tolling Scenarios
              </span>
              <span className="text-[11px] text-slate-400">
                Current: <strong className="text-cyan-300">{SCENARIO_ITEMS.find((s) => s.id === activeScenario)?.label}</strong>
              </span>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-2">
              {SCENARIO_ITEMS.map((item) => {
                const isSelected = activeScenario === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectScenario(item.id)}
                    className={`text-left p-2.5 rounded-xl border transition-all ${
                      isSelected
                        ? 'bg-cyan-950/80 border-cyan-400 text-white shadow-lg shadow-cyan-950/40 ring-1 ring-cyan-400'
                        : 'bg-slate-900/60 border-white/8 text-slate-300 hover:border-white/20 hover:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                        {item.badge}
                      </span>
                    </div>
                    <p className="font-semibold text-xs leading-snug truncate">{item.label}</p>
                    <p className="text-[10px] text-slate-400 mt-0.5 line-clamp-1">{item.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Row 2: Secondary Simulation Controls, Camera Presets & Lighting */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2.5 border-t border-white/10 text-xs">
            {/* Camera Views */}
            <div className="flex items-center gap-1 bg-slate-900/80 p-1 rounded-xl border border-white/8">
              <span className="text-[11px] text-slate-400 px-2 flex items-center gap-1">
                <Camera className="w-3 h-3 text-cyan-400" /> View:
              </span>
              {[
                { id: 'follow', label: 'Follow' },
                { id: 'cockpit', label: 'Cockpit POV' },
                { id: 'obu', label: 'OBU Vault' },
                { id: 'tunnel', label: 'Tunnel' },
                { id: 'aerial', label: 'Drone' },
                { id: 'orbital', label: 'Orbit' },
              ].map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onCameraPresetChange(c.id as CameraPreset)}
                  className={`px-2.5 py-1 rounded-lg font-medium text-xs transition-colors ${
                    cameraPreset === c.id
                      ? 'bg-cyan-500 text-slate-950 font-semibold'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            {/* Time of Day */}
            <div className="flex items-center gap-1 bg-slate-900/80 p-1 rounded-xl border border-white/8">
              {[
                { id: 'daylight', label: 'Daylight', icon: Sun },
                { id: 'golden', label: 'Golden Hour', icon: Sunset },
                { id: 'night', label: 'Night (Beams)', icon: Moon },
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onTimeOfDayChange(t.id as TimeOfDay)}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium text-xs transition-colors ${
                      timeOfDay === t.id
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-300 hover:text-white hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Drive Mode, Tamper Mode & Playback */}
            <div className="flex flex-wrap items-center gap-2">
              {(activeScenario === 'tamper' || phase === 'tamper') && (
                <div className="flex items-center gap-1 bg-red-950/60 p-1 rounded-xl border border-red-500/40">
                  {[
                    { id: 'antenna', label: 'RF Shield', icon: WifiOff },
                    { id: 'power', label: 'Power Cut', icon: BatteryWarning },
                    { id: 'casing', label: 'Casing Open', icon: ShieldAlert },
                  ].map((tm) => {
                    const Icon = tm.icon;
                    return (
                      <button
                        key={tm.id}
                        type="button"
                        onClick={() => onTamperModeChange(tm.id as TamperMode)}
                        className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                          tamperMode === tm.id
                            ? 'bg-red-500 text-white font-semibold'
                            : 'text-red-200 hover:bg-red-900/60'
                        }`}
                      >
                        <Icon className="w-3 h-3" />
                        <span>{tm.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              <button
                type="button"
                onClick={() =>
                  setDriveMode((m) => (m === 'autopilot' ? 'manual' : 'autopilot'))
                }
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors ${
                  driveMode === 'manual'
                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                    : 'bg-slate-900/80 text-slate-300 border-white/8 hover:bg-slate-800'
                }`}
              >
                <Gauge className="w-3.5 h-3.5" />
                <span>{driveMode === 'manual' ? 'Manual Drive (WASD)' : 'Autopilot Cruise'}</span>
              </button>

              <button
                type="button"
                onClick={() => setPlaying((p) => !p)}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-slate-800 text-white hover:bg-slate-700 transition-colors border border-white/10"
              >
                {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{playing ? 'Pause' : 'Resume'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
