import React, { useState } from 'react';
import { Check, Copy, Lock, Radio, Satellite, ShieldAlert, X } from 'lucide-react';
import { EXPERT_3D_VISUALIZATION_PROMPT } from '../data/corridors';

interface SystemSpecDrawerProps {
  open: boolean;
  onClose: () => void;
}

export const SystemSpecDrawer: React.FC<SystemSpecDrawerProps> = ({ open, onClose }) => {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(EXPERT_3D_VISUALIZATION_PROMPT);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback ignored
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/60">
      <div className="w-full max-w-2xl h-full bg-[#0E1420] border-l border-white/10 flex flex-col shadow-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              Pure GNSS + 5G V2X Deployment Architecture
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Zero Roadside Cameras · Zero FASTag Gantries · On-Device Privacy Vault
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            aria-label="Close Architecture Drawer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6 text-sm text-slate-300">
          <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-xl border border-white/10 bg-slate-900/60 p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-cyan-300 font-medium">
                <Satellite className="w-4 h-4" />
                <span>01. Multi-Constellation Ignition</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Sealed OBU powers on via vehicle + backup battery, validates IMU sensors & tamper
                seal, locks GPS + NavIC + Galileo + GLONASS (2–5m accuracy), and establishes a
                5G V2X session with a temporary anonymous token.
              </p>
            </div>

            <div className="rounded-xl border border-white/10 bg-slate-900/60 p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-sky-300 font-medium">
                <Radio className="w-4 h-4" />
                <span>02. Map-Matching & 5G V2X</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Every 1–2s the OBU matches coordinates against its onboard notified-highway map
                (&gt;99% accuracy). In tunnels, accelerometer + gyroscope dead-reckoning continues
                while 5G PC5 sidelink relays heartbeats.
              </p>
            </div>

            <div className="rounded-xl border border-white/10 bg-slate-900/60 p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-emerald-300 font-medium">
                <Lock className="w-4 h-4" />
                <span>03. Local Settlement Vault</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Full GPS breadcrumbs never leave the vehicle. Only three fields transmit over 5G
                V2X: Temporary Anonymous Token, Final Toll Amount, and Cryptographic Integrity
                Proof. Token and local history are purged post-settlement.
              </p>
            </div>

            <div className="rounded-xl border border-white/10 bg-slate-900/60 p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-red-300 font-medium">
                <ShieldAlert className="w-4 h-4" />
                <span>04. Real-Time Anti-Tampering</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Power cuts trigger backup battery alerts; antenna shielding is caught by IMU motion
                mismatch; casing breach sets an irreversible tamper flag blocking fitness &amp;
                insurance renewal—without live location surveillance.
              </p>
            </div>
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-base font-semibold text-white">
                  Expert 3D Visualization Prompt (5G V2X Integrated)
                </h3>
                <p className="text-xs text-slate-400">
                  Production-ready prompt for 8K Unreal Engine / AI video generation tools
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyPrompt}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 transition-colors shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied Prompt' : 'Copy Full Prompt'}</span>
              </button>
            </div>

            <pre className="rounded-xl border border-white/10 bg-[#070A10] p-4 text-xs text-slate-300 font-mono whitespace-pre-wrap leading-relaxed max-h-[360px] overflow-y-auto">
              {EXPERT_3D_VISUALIZATION_PROMPT}
            </pre>
          </section>
        </div>
      </div>
    </div>
  );
};
