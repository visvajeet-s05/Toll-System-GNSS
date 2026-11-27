import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Lock,
  Receipt,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  CorridorConfig,
  PaymentTransaction,
  RoadSegment,
  SecurityEvent,
  SignedTollEvent,
} from '../types/tollEngine';
import {
  fetchAllAuditRecords,
  fetchCorridorNetwork,
  updateCorridorConfig,
  updateSegmentConfig,
} from '../services/tollApi';

interface CorridorAdminPanelProps {
  open: boolean;
  corridorId: string;
  onClose: () => void;
  onNetworkUpdated?: () => void;
}

export const CorridorAdminPanel: React.FC<CorridorAdminPanelProps> = ({
  open,
  corridorId,
  onClose,
  onNetworkUpdated,
}) => {
  const [corridor, setCorridor] = useState<CorridorConfig | null>(null);
  const [segments, setSegments] = useState<RoadSegment[]>([]);
  const [events, setEvents] = useState<SignedTollEvent[]>([]);
  const [payments, setPayments] = useState<PaymentTransaction[]>([]);
  const [securityEvents, setSecurityEvents] = useState<SecurityEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [tariffInput, setTariffInput] = useState('2.00');
  const [endpointInput, setEndpointInput] = useState('60');

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [net, audit] = await Promise.all([
        fetchCorridorNetwork(corridorId),
        fetchAllAuditRecords(),
      ]);
      setCorridor(net.corridor);
      setSegments(net.segments);
      setTariffInput(net.corridor.tariff_per_km_inr.toFixed(2));
      setEndpointInput(String(net.corridor.virtual_endpoint_chainage_km));
      setEvents(audit.events);
      setPayments(audit.payments);
      setSecurityEvents(audit.security_events);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach backend toll engine');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      void loadData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, corridorId]);

  if (!open) return null;

  const handleToggleCorridorActive = async () => {
    if (!corridor) return;
    setSaving(true);
    try {
      const updated = await updateCorridorConfig(corridor.corridor_id, {
        active: !corridor.active,
      });
      setCorridor(updated);
      onNetworkUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle corridor status');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTariffAndEndpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!corridor) return;
    const tariff = parseFloat(tariffInput);
    const endpointKm = parseFloat(endpointInput);
    if (!Number.isFinite(tariff) || tariff < 0 || !Number.isFinite(endpointKm) || endpointKm <= 0) {
      setError('Enter valid positive values for tariff and virtual endpoint km.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await updateCorridorConfig(corridor.corridor_id, {
        tariff_per_km_inr: tariff,
        virtual_endpoint_chainage_km: endpointKm,
      });
      setCorridor(updated);
      onNetworkUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update corridor parameters');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleSegmentTollable = async (seg: RoadSegment) => {
    setSaving(true);
    try {
      const updated = await updateSegmentConfig(seg.segment_id, {
        is_tollable: !seg.is_tollable,
      });
      setSegments((prev) => prev.map((s) => (s.segment_id === updated.segment_id ? updated : s)));
      onNetworkUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update road segment');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-end">
      <div className="w-full max-w-2xl h-full bg-[#0B0F17] border-l border-white/15 flex flex-col shadow-2xl">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between bg-[#0E1420]">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="w-5 h-5 text-cyan-400" />
            <div>
              <h3 className="font-display text-base font-semibold text-white">
                Authoritative Corridor Admin &amp; Audit Ledger
              </h3>
              <p className="text-[11px] text-slate-400">
                Server-enforced road-segment eligibility, tariffs, signed toll events &amp; sandbox receipts
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
              title="Refresh from Backend SQLite Store"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
              aria-label="Close Admin Panel"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {error && (
            <div className="rounded-lg border border-red-500/40 bg-red-950/50 px-3 py-2 text-red-200">
              {error}
            </div>
          )}

          {corridor && (
            <div className="rounded-xl border border-white/10 bg-slate-900/60 p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="font-mono text-[10px] uppercase tracking-wider text-cyan-300">
                    {corridor.code} · {corridor.corridor_id}
                  </span>
                  <h4 className="text-sm font-semibold text-white mt-0.5">{corridor.name}</h4>
                  <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                    {corridor.real_length_note}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleToggleCorridorActive}
                  className={`px-3 py-1.5 rounded-lg font-semibold shrink-0 border transition-colors ${
                    corridor.active
                      ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300 hover:bg-emerald-500/25'
                      : 'bg-red-500/15 border-red-400/50 text-red-300 hover:bg-red-500/25'
                  }`}
                >
                  {corridor.active ? 'CORRIDOR ACTIVE' : 'CORRIDOR DISABLED'}
                </button>
              </div>

              <form onSubmit={handleSaveTariffAndEndpoint} className="grid grid-cols-3 gap-2.5 pt-2 border-t border-white/10">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Tariff (₹/km)</label>
                  <input
                    type="number"
                    step="0.05"
                    min="0"
                    value={tariffInput}
                    onChange={(e) => setTariffInput(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-white/15 text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Virtual Toll End (km)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    value={endpointInput}
                    onChange={(e) => setEndpointInput(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-white/15 text-white font-mono"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={saving}
                    className="w-full py-1.5 px-3 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold transition-colors"
                  >
                    Save Policy
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Road Segments Table */}
          <div className="rounded-xl border border-white/10 bg-slate-900/60 p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-white flex items-center gap-1.5">
                <Database className="w-4 h-4 text-emerald-400" />
                Road-Network Graph Segments ({segments.length})
              </span>
              <span className="text-[10px] text-slate-400">Toggle eligibility server-side</span>
            </div>

            <div className="max-h-56 overflow-y-auto divide-y divide-white/8 pr-1">
              {segments.map((seg) => (
                <div key={seg.segment_id} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono text-[10px] ${
                          seg.is_tollable
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-slate-800 text-slate-300 border border-white/10'
                        }`}
                      >
                        {seg.road_classification}
                      </span>
                      <span className="font-mono text-[10px] text-slate-500">
                        L{seg.layer_level} · {seg.segment_length_km.toFixed(2)} km
                      </span>
                    </div>
                    <p className="text-slate-200 font-medium truncate mt-0.5">{seg.name}</p>
                  </div>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleToggleSegmentTollable(seg)}
                    className={`px-2 py-1 rounded text-[10px] font-mono shrink-0 border ${
                      seg.is_tollable
                        ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                        : 'bg-slate-950 border-white/15 text-slate-400'
                    }`}
                  >
                    {seg.is_tollable ? 'TOLLABLE' : 'FREE (₹0)'}
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Persisted Payment Receipts & Signed Events */}
          <div className="rounded-xl border border-white/10 bg-slate-900/60 p-4 space-y-2.5">
            <span className="font-semibold text-white flex items-center gap-1.5">
              <Receipt className="w-4 h-4 text-emerald-400" />
              Persisted Payment Receipts &amp; HMAC Events ({payments.length})
            </span>
            {payments.length === 0 ? (
              <p className="text-[11px] text-slate-400">
                No settled receipts yet. Complete the 60 km corridor or trigger an early exit in the simulator.
              </p>
            ) : (
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {payments.map((p) => {
                  const ev = events.find((e) => e.event_id === p.event_id);
                  return (
                    <div
                      key={p.transaction_id}
                      className="rounded-lg border border-white/10 bg-slate-950/70 p-2.5 space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[11px] font-semibold text-emerald-300 flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {p.receipt_number} · ₹{p.amount_inr.toFixed(2)}
                        </span>
                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                          {p.status} ({p.mode})
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300">
                        Verified Tollable Distance: <strong>{p.verified_distance_km.toFixed(2)} km</strong> ·{' '}
                        {p.vehicle_id}
                      </p>
                      {ev && (
                        <p className="font-mono text-[9px] text-slate-500 truncate flex items-center gap-1">
                          <Lock className="w-3 h-3 text-cyan-400 shrink-0" />
                          HMAC-SHA256: {ev.signature_hmac_sha256}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Security & Anti-Fraud Logs */}
          <div className="rounded-xl border border-white/10 bg-slate-900/60 p-4 space-y-2">
            <span className="font-semibold text-white flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-amber-400" />
              GNSS Security &amp; Integrity Events ({securityEvents.length})
            </span>
            {securityEvents.length === 0 ? (
              <p className="text-[11px] text-slate-400">No tamper, jump, or extended outage anomalies logged.</p>
            ) : (
              <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                {securityEvents.map((se) => (
                  <div key={se.id} className="rounded bg-slate-950/80 border border-white/8 px-2.5 py-1.5">
                    <div className="flex items-center justify-between font-mono text-[10px]">
                      <span className="text-amber-300">{se.event_code}</span>
                      <span className="text-slate-500">{se.severity}</span>
                    </div>
                    <p className="text-[11px] text-slate-300 mt-0.5">{se.message}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
