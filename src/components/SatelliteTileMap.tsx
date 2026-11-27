import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import type { LatLngLiteral } from '../types/tolling';

export type SatelliteBaseStyle = 'hybrid' | 'satellite' | 'dark';

export interface TileProjectionApi {
  latLngToPx: (lat: number, lng: number) => { x: number; y: number };
  pxPerMeter: (lat: number) => number;
  width: number;
  height: number;
  zoom: number;
}

interface SatelliteTileMapProps {
  center: LatLngLiteral;
  zoom: number;
  baseStyle?: SatelliteBaseStyle;
  interactive?: boolean;
  showZoomControls?: boolean;
  rotationDeg?: number;
  onUserPanOrZoom?: () => void;
  onZoomChange?: (nextZoom: number) => void;
  children?: (proj: TileProjectionApi) => React.ReactNode;
}

const TILE_SIZE = 256;
const MAX_MERCATOR_LAT = 85.05112878;

function clampLat(lat: number): number {
  return Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
}

function latLngToWorldPx(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const clamped = clampLat(lat);
  const sinLat = Math.sin((clamped * Math.PI) / 180);
  const x = ((lng + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function worldPxToLatLng(wx: number, wy: number, zoom: number): LatLngLiteral {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const lng = (wx / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * wy) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { lat, lng };
}

export const SatelliteTileMap: React.FC<SatelliteTileMapProps> = ({
  center,
  zoom,
  baseStyle = 'hybrid',
  interactive = true,
  showZoomControls = true,
  rotationDeg = 0,
  onUserPanOrZoom,
  onZoomChange,
  children,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 920, height: 640 });
  const [internalCenter, setInternalCenter] = useState<LatLngLiteral>(center);
  const [internalZoom, setInternalZoom] = useState<number>(zoom);
  const dragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  useEffect(() => {
    setInternalCenter(center);
  }, [center.lat, center.lng]);

  useEffect(() => {
    setInternalZoom(zoom);
  }, [zoom]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const sync = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 10 && rect.height > 10) {
        setSize({ width: rect.width, height: rect.height });
      }
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const activeZoom = Math.max(8, Math.min(18, Math.round(internalZoom)));

  const projection = useMemo<TileProjectionApi>(() => {
    const centerWorld = latLngToWorldPx(internalCenter.lat, internalCenter.lng, activeZoom);
    const topLeftX = centerWorld.x - size.width / 2;
    const topLeftY = centerWorld.y - size.height / 2;

    return {
      width: size.width,
      height: size.height,
      zoom: activeZoom,
      latLngToPx: (lat: number, lng: number) => {
        const w = latLngToWorldPx(lat, lng, activeZoom);
        return { x: w.x - topLeftX, y: w.y - topLeftY };
      },
      pxPerMeter: (lat: number) => {
        const metersPerPx =
          (156543.03392 * Math.cos((clampLat(lat) * Math.PI) / 180)) / Math.pow(2, activeZoom);
        return 1 / Math.max(0.01, metersPerPx);
      },
    };
  }, [internalCenter, activeZoom, size]);

  const tiles = useMemo(() => {
    const centerWorld = latLngToWorldPx(internalCenter.lat, internalCenter.lng, activeZoom);
    const topLeftX = centerWorld.x - size.width / 2;
    const topLeftY = centerWorld.y - size.height / 2;
    const maxTile = Math.pow(2, activeZoom);

    // Overscan by 1 tile around edges so rotated insets never show bare corners
    const extra = rotationDeg !== 0 ? 1 : 0;
    const minTx = Math.floor(topLeftX / TILE_SIZE) - extra;
    const maxTx = Math.floor((topLeftX + size.width) / TILE_SIZE) + extra;
    const minTy = Math.max(0, Math.floor(topLeftY / TILE_SIZE) - extra);
    const maxTy = Math.min(maxTile - 1, Math.floor((topLeftY + size.height) / TILE_SIZE) + extra);

    const out: Array<{
      key: string;
      left: number;
      top: number;
      satUrl: string | null;
      labelUrl: string | null;
    }> = [];

    for (let tx = minTx; tx <= maxTx; tx++) {
      const wrappedX = ((tx % maxTile) + maxTile) % maxTile;
      for (let ty = minTy; ty <= maxTy; ty++) {
        const left = tx * TILE_SIZE - topLeftX;
        const top = ty * TILE_SIZE - topLeftY;
        const satUrl =
          baseStyle === 'dark'
            ? `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${activeZoom}/${ty}/${wrappedX}`
            : `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${activeZoom}/${ty}/${wrappedX}`;
        const labelUrl =
          baseStyle === 'hybrid'
            ? `https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/${activeZoom}/${ty}/${wrappedX}`
            : null;

        out.push({
          key: `${activeZoom}-${tx}-${ty}-${baseStyle}`,
          left,
          top,
          satUrl,
          labelUrl,
        });
      }
    }
    return out;
  }, [internalCenter, activeZoom, size, baseStyle, rotationDeg]);

  const applyZoomDelta = (delta: number) => {
    const next = Math.max(8, Math.min(18, activeZoom + delta));
    setInternalZoom(next);
    onUserPanOrZoom?.();
    onZoomChange?.(next);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (!interactive) return;
    dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!interactive || !dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;
    const cw = latLngToWorldPx(internalCenter.lat, internalCenter.lng, activeZoom);
    const nextCenter = worldPxToLatLng(cw.x - dx, cw.y - dy, activeZoom);
    setInternalCenter(nextCenter);
    onUserPanOrZoom?.();
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (!interactive) return;
    e.preventDefault();
    const step = e.deltaY < 0 ? 1 : -1;
    applyZoomDelta(step);
  };

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
      className={`relative w-full h-full overflow-hidden select-none bg-[#081018] ${
        interactive ? 'cursor-grab active:cursor-grabbing' : ''
      }`}
    >
      {/* Rotatable wrapper for navigation chase insets or flat full-corridor view */}
      <div
        className="absolute inset-0"
        style={{
          transform: rotationDeg !== 0 ? `rotate(${rotationDeg}deg) scale(1.28)` : undefined,
          transformOrigin: 'center center',
        }}
      >
        {/* Crisp Satellite + Hybrid Label Slippy Tiles */}
        <div className="absolute inset-0 pointer-events-none">
          {tiles.map((t) => (
            <React.Fragment key={t.key}>
              {t.satUrl && (
                <img
                  src={t.satUrl}
                  alt=""
                  draggable={false}
                  loading="eager"
                  onError={(e) => {
                    e.currentTarget.style.opacity = '0';
                  }}
                  style={{
                    position: 'absolute',
                    left: t.left,
                    top: t.top,
                    width: TILE_SIZE + 1,
                    height: TILE_SIZE + 1,
                    maxWidth: 'none',
                    filter:
                      baseStyle === 'dark'
                        ? 'invert(91%) hue-rotate(180deg) brightness(96%) contrast(92%) saturate(85%)'
                        : 'contrast(1.04) saturate(1.08)',
                  }}
                />
              )}
              {t.labelUrl && (
                <img
                  src={t.labelUrl}
                  alt=""
                  draggable={false}
                  loading="eager"
                  onError={(e) => {
                    e.currentTarget.style.opacity = '0';
                  }}
                  style={{
                    position: 'absolute',
                    left: t.left,
                    top: t.top,
                    width: TILE_SIZE + 1,
                    height: TILE_SIZE + 1,
                    maxWidth: 'none',
                  }}
                />
              )}
            </React.Fragment>
          ))}
        </div>

        {/* Synchronized Vector Overlay Layer (Highways, Service Roads, Uncertainty, Vehicle) */}
        <svg
          width={size.width}
          height={size.height}
          viewBox={`0 0 ${size.width} ${size.height}`}
          className="absolute inset-0 pointer-events-none overflow-visible"
        >
          {children?.(projection)}
        </svg>
      </div>

      {/* Subtle satellite vignette & zoom buttons */}
      {showZoomControls && (
        <div className="absolute top-3 right-3 z-20 flex flex-col gap-1 rounded-xl bg-[#0E1420]/90 border border-white/15 p-1 shadow-xl">
          <button
            type="button"
            onClick={() => applyZoomDelta(1)}
            className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-200 hover:bg-slate-800 hover:text-white"
            title="Zoom In"
          >
            <Plus className="w-4 h-4" />
          </button>
          <span className="text-[10px] font-mono text-center text-cyan-300 py-0.5">
            Z{activeZoom}
          </span>
          <button
            type="button"
            onClick={() => applyZoomDelta(-1)}
            className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-200 hover:bg-slate-800 hover:text-white"
            title="Zoom Out"
          >
            <Minus className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Attribution */}
      <div className="pointer-events-none absolute bottom-1.5 right-2.5 z-10 text-[9px] text-slate-300/80 bg-black/50 px-1.5 py-0.5 rounded">
        {baseStyle === 'dark'
          ? 'Dark Atlas © Esri / HERE / OSM WGS-84'
          : 'Satellite Imagery © Esri World Imagery · Place Labels © Esri'}
      </div>
    </div>
  );
};
