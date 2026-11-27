import React, { useMemo, useState } from 'react';
import { Compass, Layers, LocateFixed, ZoomIn, ZoomOut } from 'lucide-react';
import type {
  CorridorConfig,
  RoadSegment,
  TollSegmentSession,
} from '../types/tollEngine';
import type { LatLngLiteral } from '../types/tolling';
import {
  SatelliteBaseStyle,
  SatelliteTileMap,
  TileProjectionApi,
} from './SatelliteTileMap';
import { VehicleMarkerSvg } from './VehicleMarkerSvg';

interface CorridorNetworkCanvasProps {
  corridor: CorridorConfig | null;
  segments: RoadSegment[];
  session: TollSegmentSession | null;
  vehiclePos: LatLngLiteral | null;
  vehicleHeadingDeg: number;
  accuracyMeters: number;
}

export const CorridorNetworkCanvas: React.FC<CorridorNetworkCanvasProps> = ({
  corridor,
  segments,
  session,
  vehiclePos,
  vehicleHeadingDeg,
  accuracyMeters,
}) => {
  const [baseStyle, setBaseStyle] = useState<SatelliteBaseStyle>('hybrid');
  const [followMode, setFollowMode] = useState<'overview' | 'chase' | 'service_gap'>('overview');
  const [manualOverride, setManualOverride] = useState(false);
  const [manualZoom, setManualZoom] = useState(11);

  const overviewCenter = useMemo<LatLngLiteral>(() => {
    const pts = segments.flatMap((s) => s.polyline);
    if (pts.length === 0) {
      return { lat: 12.95, lng: 80.11 };
    }
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;
    for (const p of pts) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lng < minLng) minLng = p.lng;
      if (p.lng > maxLng) maxLng = p.lng;
    }
    return {
      lat: (minLat + maxLat) / 2,
      lng: (minLng + maxLng) / 2,
    };
  }, [segments]);

  const mapCenter: LatLngLiteral =
    !manualOverride && (followMode === 'chase' || followMode === 'service_gap') && vehiclePos
      ? vehiclePos
      : overviewCenter;

  const mapZoom: number = manualOverride
    ? manualZoom
    : followMode === 'service_gap'
    ? 17
    : followMode === 'chase'
    ? 15
    : corridor?.corridor_id === 'maduravoyal-bypass-60km'
    ? 11
    : 9;

  const activeSegId = session?.matched_segment_id ?? null;
  const exit42Seg = segments.find((s) => s.segment_id === 'seg_mv_exit_42');
  const flyoverSeg = segments.find((s) => s.road_classification === 'FLYOVER');

  const buildSvgPath = (pts: Array<{ lat: number; lng: number }>, proj: TileProjectionApi) => {
    if (pts.length === 0) return '';
    return pts
      .map((p, idx) => {
        const { x, y } = proj.latLngToPx(p.lat, p.lng);
        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  };

  return (
    <div className="relative w-full h-full bg-[#081018] overflow-hidden">
      {/* Top-Left Satellite Style + Navigation Follow Controls (Crisp Single-Row Toolbar) */}
      <div className="absolute top-3 left-3 right-14 z-20 flex flex-wrap items-center gap-2 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-1 rounded-xl bg-[#0A101B]/88 backdrop-blur-md border border-white/15 p-1 shadow-xl">
          <Layers className="w-3.5 h-3.5 text-cyan-400 ml-1.5 mr-0.5" />
          {(
            [
              { id: 'hybrid' as const, label: 'Satellite Hybrid' },
              { id: 'satellite' as const, label: 'Pure Satellite' },
              { id: 'dark' as const, label: 'Night Atlas' },
            ]
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setBaseStyle(opt.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                baseStyle === opt.id
                  ? 'bg-cyan-500 text-slate-950 font-semibold'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => {
            setManualOverride(false);
            setFollowMode((m) => (m === 'chase' ? 'overview' : 'chase'));
          }}
          className={`pointer-events-auto flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold shadow-xl backdrop-blur-md transition-colors ${
            !manualOverride && followMode === 'chase'
              ? 'bg-cyan-500 text-slate-950 border-cyan-400'
              : 'bg-[#0A101B]/88 text-slate-200 border-white/15 hover:bg-slate-800'
          }`}
        >
          <Compass className="w-3.5 h-3.5" />
          <span>{!manualOverride && followMode === 'chase' ? 'Satellite Chase On' : 'Satellite Follow'}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setManualOverride(false);
            setFollowMode((m) => (m === 'service_gap' ? 'overview' : 'service_gap'));
          }}
          className={`pointer-events-auto flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold shadow-xl backdrop-blur-md transition-colors ${
            !manualOverride && followMode === 'service_gap'
              ? 'bg-emerald-500 text-slate-950 border-emerald-400'
              : 'bg-[#0A101B]/88 text-slate-200 border-white/15 hover:bg-slate-800'
          }`}
          title="Zoom to real satellite imagery showing 18m Service Road vs Highway separation"
        >
          {!manualOverride && followMode === 'service_gap' ? (
            <ZoomOut className="w-3.5 h-3.5" />
          ) : (
            <ZoomIn className="w-3.5 h-3.5" />
          )}
          <span>
            {!manualOverride && followMode === 'service_gap'
              ? 'Full Corridor View'
              : 'Inspect 18m Service Road Gap'}
          </span>
        </button>

        {manualOverride && (
          <button
            type="button"
            onClick={() => {
              setManualOverride(false);
              setFollowMode('overview');
            }}
            className="pointer-events-auto flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-500/20 backdrop-blur-md border border-amber-400/50 text-amber-200 text-[11px] font-semibold shadow-xl hover:bg-amber-500/30"
          >
            <LocateFixed className="w-3.5 h-3.5" />
            <span>Re-Center</span>
          </button>
        )}
      </div>

      {/* Bottom-Right Compact Frosted Map Legend (Cleanly above Attribution) */}
      <div className="pointer-events-none hidden sm:flex items-center gap-3 absolute bottom-7 right-3 z-20 rounded-xl bg-[#0A101B]/88 backdrop-blur-md border border-white/12 px-3 py-1.5 text-[10px] text-slate-200 shadow-xl">
        <span className="flex items-center gap-1">
          <span className="w-3 h-1 bg-emerald-400 rounded-full inline-block" /> Tollable Highway
        </span>
        <span className="flex items-center gap-1">
          <span className="w-3 h-1 bg-slate-300 rounded-full inline-block" /> Service / Local (₹0)
        </span>
        <span className="flex items-center gap-1">
          <span className="w-3 h-1 bg-amber-400 rounded-full inline-block" /> Ramps
        </span>
        <span className="flex items-center gap-1">
          <span className="w-3 h-1 bg-indigo-400 rounded-full inline-block" /> L1 Flyover
        </span>
      </div>

      <SatelliteTileMap
        center={mapCenter}
        zoom={mapZoom}
        baseStyle={baseStyle}
        interactive={true}
        showZoomControls={true}
        onUserPanOrZoom={() => setManualOverride(true)}
        onZoomChange={(z) => setManualZoom(z)}
      >
        {(proj) => {
          const isStreetZoom = proj.zoom >= 15;
          const vPx = vehiclePos ? proj.latLngToPx(vehiclePos.lat, vehiclePos.lng) : null;
          const uncertaintyPx = vehiclePos
            ? Math.max(8, Math.min(54, accuracyMeters * proj.pxPerMeter(vehiclePos.lat)))
            : 12;

          return (
            <>
              {/* Non-Tollable Service / Local / Residential / Ramps / Flyover */}
              {segments
                .filter((s) => !s.is_tollable)
                .map((seg) => {
                  const pathD = buildSvgPath(seg.polyline, proj);
                  if (!pathD) return null;
                  const isMatched = seg.segment_id === activeSegId;
                  const stroke =
                    seg.road_classification === 'EXIT_RAMP' ||
                    seg.road_classification === 'ENTRY_RAMP'
                      ? '#f59e0b'
                      : seg.road_classification === 'FLYOVER' ||
                        seg.road_classification === 'UNDERPASS'
                      ? '#818cf8'
                      : '#cbd5e1';
                  const dash =
                    seg.road_classification === 'EXIT_RAMP' ||
                    seg.road_classification === 'ENTRY_RAMP'
                      ? '6 4'
                      : undefined;
                  return (
                    <g key={seg.segment_id}>
                      <path
                        d={pathD}
                        fill="none"
                        stroke="#020617"
                        strokeWidth={isStreetZoom ? 8 : 4.5}
                        strokeOpacity={0.65}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d={pathD}
                        fill="none"
                        stroke={isMatched ? '#fbbf24' : stroke}
                        strokeWidth={isMatched ? (isStreetZoom ? 6 : 4.2) : isStreetZoom ? 4.2 : 2.5}
                        strokeOpacity={0.94}
                        strokeDasharray={dash}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </g>
                  );
                })}

              {/* Tollable Highway Mainline in High-Contrast Emerald Green */}
              {segments
                .filter((s) => s.is_tollable)
                .map((seg) => {
                  const pathD = buildSvgPath(seg.polyline, proj);
                  if (!pathD) return null;
                  const isMatched = seg.segment_id === activeSegId;
                  return (
                    <g key={seg.segment_id}>
                      <path
                        d={pathD}
                        fill="none"
                        stroke="#022c22"
                        strokeWidth={isStreetZoom ? 11 : 7.5}
                        strokeOpacity={0.82}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d={pathD}
                        fill="none"
                        stroke={isMatched ? '#34d399' : '#10b981'}
                        strokeWidth={isMatched ? (isStreetZoom ? 7 : 5) : isStreetZoom ? 5.5 : 4}
                        strokeOpacity={0.97}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </g>
                  );
                })}

              {/* Verified Travel Trail */}
              {session && session.matched_path.length >= 2 && (
                <path
                  d={buildSvgPath(session.matched_path, proj)}
                  fill="none"
                  stroke="#22d3ee"
                  strokeWidth={isStreetZoom ? 3.5 : 2.6}
                  strokeOpacity={0.92}
                  strokeLinecap="round"
                />
              )}

              {/* Checkpoints (No Circular Highway Geofence) */}
              {corridor && (() => {
                const entryPx = proj.latLngToPx(corridor.entry_coord.lat, corridor.entry_coord.lng);
                const endPx = proj.latLngToPx(
                  corridor.virtual_endpoint_coord.lat,
                  corridor.virtual_endpoint_coord.lng
                );
                const ex42Px = exit42Seg
                  ? proj.latLngToPx(exit42Seg.polyline[0].lat, exit42Seg.polyline[0].lng)
                  : null;
                const flyPx = flyoverSeg
                  ? proj.latLngToPx(
                      flyoverSeg.polyline[Math.floor(flyoverSeg.polyline.length / 2)].lat,
                      flyoverSeg.polyline[Math.floor(flyoverSeg.polyline.length / 2)].lng
                    )
                  : null;

                return (
                  <>
                    <g transform={`translate(${entryPx.x}, ${entryPx.y})`}>
                      <circle r={7} fill="#10b981" stroke="#022c22" strokeWidth={2.5} />
                      <rect x={10} y={-9} width={92} height={18} rx={4} fill="rgba(2,6,23,0.85)" />
                      <text x={15} y={4} fill="#6ee7b7" fontSize="10" fontWeight="700">
                        ENTRY 0.00 km
                      </text>
                    </g>

                    {ex42Px && (
                      <g transform={`translate(${ex42Px.x}, ${ex42Px.y})`}>
                        <circle r={6.5} fill="#f59e0b" stroke="#451a03" strokeWidth={2} />
                        <rect x={10} y={-9} width={96} height={18} rx={4} fill="rgba(2,6,23,0.85)" />
                        <text x={15} y={4} fill="#fde68a" fontSize="10" fontWeight="700">
                          KM-42 EARLY EXIT
                        </text>
                      </g>
                    )}

                    {flyPx && (
                      <g transform={`translate(${flyPx.x}, ${flyPx.y})`}>
                        <rect
                          x={-5.5}
                          y={-5.5}
                          width={11}
                          height={11}
                          rx={2}
                          fill="#818cf8"
                          stroke="#1e1b4b"
                          strokeWidth={1.5}
                        />
                        <rect x={-130} y={-22} width={120} height={16} rx={4} fill="rgba(2,6,23,0.82)" />
                        <text x={-125} y={-10} fill="#c7d2fe" fontSize="9.5" fontWeight="700">
                          L1 FLYOVER CROSSING (₹0)
                        </text>
                      </g>
                    )}

                    <g transform={`translate(${endPx.x}, ${endPx.y})`}>
                      <circle r={7.5} fill="#06b6d4" stroke="#083344" strokeWidth={2.5} />
                      <rect x={10} y={-9} width={132} height={18} rx={4} fill="rgba(2,6,23,0.85)" />
                      <text x={15} y={4} fill="#67e8f9" fontSize="10" fontWeight="700">
                        VIRTUAL TOLL END {corridor.virtual_endpoint_chainage_km.toFixed(0)} km
                      </text>
                    </g>
                  </>
                );
              })()}

              {/* Vehicle GNSS Uncertainty Radius + Top-Down Realistic Car */}
              {vPx && (
                <g transform={`translate(${vPx.x}, ${vPx.y})`}>
                  <circle
                    r={uncertaintyPx}
                    fill="rgba(34,211,238,0.16)"
                    stroke="#22d3ee"
                    strokeWidth={1.5}
                    strokeDasharray="3 3"
                  />
                  <foreignObject x={-19} y={-19} width={38} height={38}>
                    <div
                      style={{
                        width: '38px',
                        height: '38px',
                        transform: `rotate(${vehicleHeadingDeg}deg)`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <VehicleMarkerSvg
                        size="md"
                        inTunnel={session?.state === 'TEMPORARY_POSITION_UNCERTAIN'}
                        isHero={true}
                      />
                    </div>
                  </foreignObject>
                </g>
              )}
            </>
          );
        }}
      </SatelliteTileMap>
    </div>
  );
};
