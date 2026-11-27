import { useEffect, useState } from 'react';
import { INDIAN_HIGHWAY_CORRIDORS } from './data/corridors';
import { HighwayViewport3D } from './components/HighwayViewport3D';
import { GoogleMapsCorridorAnalyzer } from './components/GoogleMapsCorridorAnalyzer';
import { SystemSpecDrawer } from './components/SystemSpecDrawer';
import {
  CameraPreset,
  HighwayCorridor,
  SimulationPhase,
  TamperMode,
  TimeOfDay,
} from './types/tolling';

type ActiveView = 'simulation' | 'map';

export default function App() {
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [activeView, setActiveView] = useState<ActiveView>('simulation');
  const [specDrawerOpen, setSpecDrawerOpen] = useState(false);

  const [selectedCorridor, setSelectedCorridor] = useState<HighwayCorridor>(
    INDIAN_HIGHWAY_CORRIDORS[0]
  );
  const [phase, setPhase] = useState<SimulationPhase>('highway');
  const [tamperMode, setTamperMode] = useState<TamperMode>('none');
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('daylight');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('follow');
  const [cutawayActive, setCutawayActive] = useState(false);

  useEffect(() => {
    const handleQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuota);
  }, []);

  const handleSelectSimSection = (targetPhase: SimulationPhase) => {
    setActiveView('simulation');
    setPhase(targetPhase);
    if (targetPhase === 'tamper') {
      setTamperMode('antenna');
      setCutawayActive(true);
      setCameraPreset('obu');
    } else if (targetPhase === 'privacy' || targetPhase === 'startup') {
      setTamperMode('none');
      setCutawayActive(true);
      setCameraPreset('obu');
    } else if (targetPhase === 'scale') {
      setTamperMode('none');
      setCutawayActive(false);
      setCameraPreset('aerial');
    } else {
      setTamperMode('none');
      setCutawayActive(false);
      setCameraPreset('follow');
    }
  };

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#070A0F] text-slate-100 flex flex-col font-sans">
      {/* Top-Level Google Maps Demo Quota Notification Banner */}
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm shrink-0">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Main Top Bar (Professional Dark Engineering Header) */}
      <header className="fixed top-0 left-0 right-0 z-30 h-16 px-4 md:px-6 bg-[#090D14]/98 border-b border-white/10 flex items-center justify-between gap-3 md:gap-5 backdrop-blur-md">
        {/* Zone 1: Brand Wordmark & Indian Highway Badge */}
        <div className="flex items-center gap-2.5 shrink-0 min-w-0">
          <button
            type="button"
            onClick={() => setActiveView('simulation')}
            className="font-display text-sm md:text-base font-bold tracking-tight text-white whitespace-nowrap text-left hover:text-cyan-300 transition-colors flex items-center gap-2"
          >
            <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-pulse shadow-sm shadow-cyan-400 shrink-0" />
            <span>NavIC-Toll Studio</span>
          </button>

          {/* Quick Highway Corridor Selector */}
          <div className="relative hidden xl:flex items-center">
            <select
              value={selectedCorridor.id}
              onChange={(e) => {
                const c = INDIAN_HIGHWAY_CORRIDORS.find((item) => item.id === e.target.value);
                if (c) setSelectedCorridor(c);
              }}
              className="appearance-none h-8 w-[260px] 2xl:w-[310px] truncate bg-slate-900/95 text-cyan-300 text-xs font-mono font-semibold rounded-lg pl-2.5 pr-7 border border-cyan-500/35 focus:outline-none focus:ring-1 focus:ring-cyan-400 cursor-pointer"
              title="Switch National Highway Expressway Alignment"
            >
              {INDIAN_HIGHWAY_CORRIDORS.map((c) => (
                <option key={c.id} value={c.id} className="bg-slate-900 text-slate-200">
                  {c.code} · {c.name.split('(')[0].trim()} (₹{c.tariffPerKmInr}/km)
                </option>
              ))}
            </select>
            <svg
              className="pointer-events-none absolute right-2 w-3.5 h-3.5 text-cyan-400"
              viewBox="0 0 20 20"
              fill="currentColor"
              aria-hidden="true"
            >
              <path
                fillRule="evenodd"
                d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                clipRule="evenodd"
              />
            </svg>
          </div>
        </div>

        {/* Zone 2: Navigation Links (5 Core Navigation Modules) */}
        <nav className="hidden lg:flex items-center gap-4 xl:gap-5 text-xs xl:text-sm font-medium text-slate-300">
          <button
            type="button"
            onClick={() => handleSelectSimSection('highway')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              activeView === 'simulation' && (phase === 'highway' || phase === 'startup' || phase === 'scale')
                ? 'text-white border-cyan-400 font-semibold'
                : 'border-transparent hover:text-white hover:border-white/30'
            }`}
          >
            1. 3D Simulation
          </button>
          <button
            type="button"
            onClick={() => setActiveView('map')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              activeView === 'map'
                ? 'text-white border-cyan-400 font-semibold'
                : 'border-transparent hover:text-white hover:border-white/30'
            }`}
          >
            2. Route &amp; Traffic Map
          </button>
          <button
            type="button"
            onClick={() => handleSelectSimSection('privacy')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              activeView === 'simulation' && phase === 'privacy'
                ? 'text-white border-emerald-400 font-semibold'
                : 'border-transparent hover:text-white hover:border-white/30'
            }`}
          >
            3. Privacy Vault
          </button>
          <button
            type="button"
            onClick={() => handleSelectSimSection('tamper')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              activeView === 'simulation' && phase === 'tamper'
                ? 'text-white border-red-400 font-semibold'
                : 'border-transparent hover:text-white hover:border-white/30'
            }`}
          >
            4. Anti-Tamper
          </button>
        </nav>

        {/* Zone 3: System Spec Action */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSpecDrawerOpen(true)}
            className="px-3 py-1.5 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-lg transition-colors whitespace-nowrap shadow-md shadow-cyan-950/30 flex items-center gap-1.5"
          >
            <span>5. Specs &amp; Prompt</span>
          </button>
        </div>
      </header>

      {/* Mobile View Switcher */}
      <div className="lg:hidden fixed top-16 left-0 right-0 z-25 bg-[#090D14]/98 border-b border-white/10 px-3 py-2 flex items-center justify-between gap-1.5 overflow-x-auto">
        <button
          type="button"
          onClick={() => handleSelectSimSection('highway')}
          className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
            activeView === 'simulation' && phase === 'highway'
              ? 'bg-cyan-500 text-slate-950 font-semibold'
              : 'text-slate-300'
          }`}
        >
          3D Sim
        </button>
        <button
          type="button"
          onClick={() => setActiveView('map')}
          className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
            activeView === 'map' ? 'bg-cyan-500 text-slate-950 font-semibold' : 'text-slate-300'
          }`}
        >
          Maps
        </button>
        <button
          type="button"
          onClick={() => handleSelectSimSection('privacy')}
          className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
            activeView === 'simulation' && phase === 'privacy'
              ? 'bg-emerald-500 text-slate-950 font-semibold'
              : 'text-slate-300'
          }`}
        >
          Privacy
        </button>
        <button
          type="button"
          onClick={() => handleSelectSimSection('tamper')}
          className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
            activeView === 'simulation' && phase === 'tamper'
              ? 'bg-red-500 text-white font-semibold'
              : 'text-slate-300'
          }`}
        >
          Tamper
        </button>
      </div>

      {/* Main Viewport */}
      <main className="relative flex-1 w-full h-full pt-16">
        {activeView === 'simulation' ? (
          <HighwayViewport3D
            corridor={selectedCorridor}
            phase={phase}
            onPhaseChange={(nextPhase) => handleSelectSimSection(nextPhase)}
            tamperMode={tamperMode}
            onTamperModeChange={setTamperMode}
            timeOfDay={timeOfDay}
            onTimeOfDayChange={setTimeOfDay}
            cameraPreset={cameraPreset}
            onCameraPresetChange={setCameraPreset}
            cutawayActive={cutawayActive}
            onCutawayChange={setCutawayActive}
          />
        ) : (
          <GoogleMapsCorridorAnalyzer
            selectedCorridor={selectedCorridor}
            onSelectCorridor={setSelectedCorridor}
            onLaunchIn3D={() => {
              setActiveView('simulation');
              setPhase('highway');
              setCameraPreset('follow');
            }}
          />
        )}
      </main>

      {/* System Spec & Prompt Drawer */}
      <SystemSpecDrawer open={specDrawerOpen} onClose={() => setSpecDrawerOpen(false)} />
    </div>
  );
}
