import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  APILoadingStatus,
  InfoWindow,
  Map as GoogleMapView,
  Pin,
  useApiIsLoaded,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Activity,
  ArrowRight,
  Car,
  Compass,
  Eye,
  Layers,
  Navigation,
  Pause,
  Play,
  Radio,
  Receipt,
  RotateCcw,
  Route as RouteIcon,
  ShieldCheck,
  SlidersHorizontal,
  TrafficCone,
  TrendingDown,
  X,
} from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { INDIAN_HIGHWAY_CORRIDORS } from '../data/corridors';
import {
  buildRouteVertices,
  lerpAngleDeg,
  RouteVertex,
  sampleVerticesAtFraction,
  setCorridorRouteVertices,
} from '../data/corridorRoutes';
import {
  createGoogleMaps3DVehicleOverlay,
  OverlayRenderState,
  OverlayVehicleActor,
  WebGLOverlayViewCtor,
} from '../scene/GoogleMaps3DOverlay';
import {
  closeTollSession,
  DemoScenarioKind,
  DemoTracePoint,
  fetchCorridorNetwork,
  fetchDemoScenarioTrace,
  sendTelemetryUpdate,
} from '../services/tollApi';
import type { CorridorConfig, RoadSegment, TollSegmentSession } from '../types/tollEngine';
import { CorridorCheckpoint, HighwayCorridor, LatLngLiteral } from '../types/tolling';
import { CorridorAdminPanel } from './CorridorAdminPanel';
import { CorridorNetworkCanvas } from './CorridorNetworkCanvas';
import { VehicleMarkerSvg } from './VehicleMarkerSvg';

interface GoogleMapsCorridorAnalyzerProps {
  selectedCorridor: HighwayCorridor;
  onSelectCorridor: (corridor: HighwayCorridor) => void;
  onLaunchIn3D: () => void;
}

type MapTypeOption = 'roadmap' | 'satellite' | 'hybrid' | 'terrain';
type MapCameraMode = 'overview' | 'nav_follow';

interface ComputedRouteStats {
  distanceKm: number;
  durationMins: number;
  estimatedTollInr: number;
  trafficCondition: 'Free-Flow' | 'Moderate Flow' | 'Heavy Congestion';
  avgSpeedKmh: number;
}

interface VehicleDriveState {
  position: LatLngLiteral;
  headingDeg: number;
  elapsedKm: number;
  progress: number;
  nearTunnel: boolean;
  trafficActors: OverlayVehicleActor[];
}

const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

function isQuotaError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err).toUpperCase();
  return (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('QUOTA') ||
    msg.includes('429')
  );
}

/**
 * Offsets a lat/lng point forward along a compass bearing by `meters` so the
 * chase camera looks ahead down the highway rather than centering on the bumper.
 */
function offsetLatLngByMeters(
  origin: LatLngLiteral,
  bearingDeg: number,
  meters: number
): LatLngLiteral {
  const rad = (bearingDeg * Math.PI) / 180;
  const dLat = (meters * Math.cos(rad)) / 111320;
  const dLng =
    (meters * Math.sin(rad)) / (111320 * Math.max(0.2, Math.cos((origin.lat * Math.PI) / 180)));
  return { lat: origin.lat + dLat, lng: origin.lng + dLng };
}

interface MapsPolylineHandle {
  setOptions: (opts: {
    strokeColor?: string;
    strokeOpacity?: number;
    strokeWeight?: number;
    zIndex?: number;
    path?: LatLngLiteral[];
  }) => void;
  setMap: (map: unknown | null) => void;
  setPath?: (path: LatLngLiteral[]) => void;
}

interface MapsTrafficLayerHandle {
  setMap: (map: unknown | null) => void;
}

interface CameraMapHandle {
  fitBounds: (b: unknown) => void;
  moveCamera: (opts: {
    center?: LatLngLiteral;
    zoom?: number;
    heading?: number;
    tilt?: number;
  }) => void;
  getRenderingType?: () => string;
  addListener: (
    event: string,
    cb: (e: { latLng?: { lat: () => number; lng: () => number } }) => void
  ) => {
    remove: () => void;
  };
}

interface StreetViewLocationResult {
  pano: string;
  description?: string;
  latLng?: { lat: () => number; lng: () => number };
}

interface StreetViewServiceHandle {
  getPanorama: (req: {
    location: LatLngLiteral;
    radius?: number;
    preference?: string;
    source?: string;
  }) => Promise<{ data: { location?: StreetViewLocationResult } }>;
}

interface StreetViewPanoramaHandle {
  setPano: (pano: string) => void;
  setPov: (pov: { heading: number; pitch: number }) => void;
  setVisible: (visible: boolean) => void;
}

type MarkerAnchorHandle = HTMLElement;

interface InnerMapContentProps {
  corridor: HighwayCorridor;
  customOrigin: string;
  customDestination: string;
  useCustomRoute: boolean;
  trafficEnabled: boolean;
  cameraMode: MapCameraMode;
  drivePlaying: boolean;
  driveSpeedMultiplier: number;
  externalProgress: number;
  progressSeekNonce: number;
  onDriveProgressSync: (nextProgress: number) => void;
  onVehicleStateChange: (state: VehicleDriveState | null) => void;
  onRouteStatsChange: (stats: ComputedRouteStats | null) => void;
  onRouteStatusChange: (loading: boolean, error: string | null) => void;
  onInspectStreetView: (location: LatLngLiteral, headingDeg: number, label: string) => void;
  onVectorOverlayActiveChange: (active: boolean) => void;
  backendSegments: RoadSegment[];
  backendSession: TollSegmentSession | null;
}

const InnerMapContent: React.FC<InnerMapContentProps> = ({
  corridor,
  customOrigin,
  customDestination,
  useCustomRoute,
  trafficEnabled,
  cameraMode,
  drivePlaying,
  driveSpeedMultiplier,
  externalProgress,
  progressSeekNonce,
  onDriveProgressSync,
  onVehicleStateChange,
  onRouteStatsChange,
  onRouteStatusChange,
  onInspectStreetView,
  onVectorOverlayActiveChange,
  backendSegments,
  backendSession,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const mapsLib = useMapsLibrary('maps');

  const polylinesRef = useRef<MapsPolylineHandle[]>([]);
  const networkSegLinesRef = useRef<MapsPolylineHandle[]>([]);
  const progressLineRef = useRef<MapsPolylineHandle | null>(null);
  const trafficLayerRef = useRef<MapsTrafficLayerHandle | null>(null);
  const routeViewportRef = useRef<unknown | null>(null);

  const [routeVertices, setRouteVertices] = useState<RouteVertex[]>([]);
  const [routeAvgSpeedKmh, setRouteAvgSpeedKmh] = useState(86);
  const [selectedCheckpoint, setSelectedCheckpoint] = useState<CorridorCheckpoint | null>(null);
  const [anchorMarker, setAnchorMarker] = useState<MarkerAnchorHandle | null>(null);
  const [isVectorMap, setIsVectorMap] = useState(false);

  // Live 60fps vehicle state (imperatively updated for WebGLOverlayView + throttled to React HUD)
  const progressRef = useRef(0);
  const smoothedCamHeadingRef = useRef<number | null>(null);
  const overlayStateRef = useRef<OverlayRenderState>({
    hero: null,
    traffic: [],
    inTunnel: false,
  });
  const overlayCtrlRef = useRef<ReturnType<typeof createGoogleMaps3DVehicleOverlay> | null>(null);
  const [domVehicleState, setDomVehicleState] = useState<VehicleDriveState | null>(null);

  // Sync manual scrubber / restart seeks into imperative progressRef
  useEffect(() => {
    progressRef.current = externalProgress;
  }, [externalProgress, progressSeekNonce]);

  // Detect Vector vs Raster map mode & attach Three.js WebGLOverlayView on Vector roads
  useEffect(() => {
    if (!map) return;
    const camMap = map as unknown as CameraMapHandle;

    const syncRenderingType = () => {
      const vectorActive = camMap.getRenderingType?.() === 'VECTOR';
      setIsVectorMap(Boolean(vectorActive));
      onVectorOverlayActiveChange(Boolean(vectorActive));
    };

    syncRenderingType();
    const listener = camMap.addListener('renderingtype_changed', syncRenderingType);
    return () => {
      listener.remove();
    };
  }, [map, onVectorOverlayActiveChange]);

  useEffect(() => {
    const WebGLOverlayCtor = (mapsLib as unknown as { WebGLOverlayView?: WebGLOverlayViewCtor } | null)
      ?.WebGLOverlayView;
    if (!map || !isVectorMap || !WebGLOverlayCtor) {
      overlayCtrlRef.current?.destroy();
      overlayCtrlRef.current = null;
      return;
    }

    const ctrl = createGoogleMaps3DVehicleOverlay(
      map,
      WebGLOverlayCtor,
      () => overlayStateRef.current
    );
    overlayCtrlRef.current = ctrl;
    return () => {
      ctrl.destroy();
      overlayCtrlRef.current = null;
    };
  }, [map, mapsLib, isVectorMap]);

  // Manage TrafficLayer lifecycle
  useEffect(() => {
    if (!map || !mapsLib) return;

    const layer: MapsTrafficLayerHandle =
      trafficLayerRef.current ?? (new mapsLib.TrafficLayer() as MapsTrafficLayerHandle);
    trafficLayerRef.current = layer;

    if (trafficEnabled) layer.setMap(map);
    else layer.setMap(null);

    return () => {
      layer.setMap(null);
    };
  }, [map, mapsLib, trafficEnabled]);

  // Allow clicking anywhere on map to inspect real Google Street View
  useEffect(() => {
    if (!map) return;
    const camMap = map as unknown as CameraMapHandle;
    const listener = camMap.addListener('click', (ev) => {
      if (!ev.latLng) return;
      onInspectStreetView(
        { lat: ev.latLng.lat(), lng: ev.latLng.lng() },
        0,
        'Selected Highway Point'
      );
    });
    return () => listener.remove();
  }, [map, onInspectStreetView]);

  // Overlay Authoritative Backend Road Segments (GREEN Tollable vs GREY Non-Tollable Service/Local Roads)
  useEffect(() => {
    if (!map || !mapsLib || useCustomRoute || backendSegments.length === 0) return;
    const PolylineCtor = (mapsLib as unknown as {
      Polyline?: new (opts: Record<string, unknown>) => MapsPolylineHandle;
    }).Polyline;
    if (!PolylineCtor) return;

    const lines: MapsPolylineHandle[] = [];
    for (const seg of backendSegments) {
      const isMatched = backendSession?.matched_segment_id === seg.segment_id;
      const strokeColor = seg.is_tollable
        ? '#10b981'
        : seg.road_classification === 'EXIT_RAMP' || seg.road_classification === 'ENTRY_RAMP'
        ? '#f59e0b'
        : seg.road_classification === 'FLYOVER' || seg.road_classification === 'UNDERPASS'
        ? '#818cf8'
        : '#94a3b8';

      const line = new PolylineCtor({
        path: seg.polyline,
        strokeColor: isMatched && !seg.is_tollable ? '#fbbf24' : strokeColor,
        strokeOpacity: isMatched ? 0.98 : seg.is_tollable ? 0.85 : 0.72,
        strokeWeight: isMatched ? 7 : seg.is_tollable ? 5 : 3,
        zIndex: seg.is_tollable ? 4 : 2,
        map,
      });
      lines.push(line);
    }
    networkSegLinesRef.current = lines;

    return () => {
      lines.forEach((l) => l.setMap(null));
      networkSegLinesRef.current = [];
    };
  }, [map, mapsLib, useCustomRoute, backendSegments, backendSession?.matched_segment_id]);

  // Compute Highway Route using modern Route.computeRoutes() with Traffic-on-Polyline
  useEffect(() => {
    if (!routesLib || !map || !mapsLib) return;

    const originParam = useCustomRoute && customOrigin.trim() ? customOrigin.trim() : corridor.origin;
    const destParam =
      useCustomRoute && customDestination.trim()
        ? customDestination.trim()
        : corridor.destination;

    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];
    progressLineRef.current?.setMap(null);
    progressLineRef.current = null;

    onRouteStatusChange(true, null);
    let cancelled = false;

    const request = {
      origin: originParam,
      destination: destParam,
      travelMode: 'DRIVING',
      routingPreference: 'TRAFFIC_AWARE',
      polylineQuality: 'HIGH_QUALITY',
      extraComputations: ['TRAFFIC_ON_POLYLINE'],
      fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs'],
    };

    const routeClass = routesLib.Route as unknown as {
      computeRoutes: (req: unknown) => Promise<{
        routes: Array<{
          path?: Array<{ lat: number | (() => number); lng: number | (() => number) }>;
          distanceMeters?: number;
          durationMillis?: number;
          viewport?: unknown;
          createPolylines?: (opts?: {
            polylineOptions?: (
              defaults: Record<string, unknown>,
              details: { speed?: string | null }
            ) => Record<string, unknown>;
          }) => MapsPolylineHandle[];
        }>;
      }>;
    };

    routeClass
      .computeRoutes(request)
      .then(({ routes }) => {
        if (cancelled) return;
        onRouteStatusChange(false, null);

        if (!routes || routes.length === 0) {
          onRouteStatsChange(null);
          setRouteVertices([]);
          onRouteStatusChange(false, 'No highway route found for the specified endpoints.');
          return;
        }

        const primaryRoute = routes[0];
        if (typeof primaryRoute.createPolylines === 'function') {
          // Layer 1: Dark high-contrast road casing so highway pops cleanly
          const casingLines = primaryRoute.createPolylines({
            polylineOptions: () => ({
              strokeColor: '#020617',
              strokeOpacity: 0.78,
              strokeWeight: 10,
              zIndex: 1,
            }),
          });
          casingLines.forEach((p) => p.setMap(map));

          // Layer 2: Traffic-aware road segments (Cyan free-flow, Amber moderate, Red jam)
          const trafficLines = primaryRoute.createPolylines({
            polylineOptions: (_defaults, details) => {
              const speedColor =
                details?.speed === 'TRAFFIC_JAM'
                  ? '#ef4444'
                  : details?.speed === 'SLOW'
                  ? '#f59e0b'
                  : '#06b6d4';
              return {
                strokeColor: speedColor,
                strokeOpacity: 0.94,
                strokeWeight: 5.5,
                zIndex: 2,
              };
            },
          });
          trafficLines.forEach((p) => p.setMap(map));

          polylinesRef.current = [...casingLines, ...trafficLines];
        }

        // Layer 3: Completed route progress glow trail
        const PolylineCtor = (mapsLib as unknown as {
          Polyline: new (opts: Record<string, unknown>) => MapsPolylineHandle;
        }).Polyline;
        if (PolylineCtor) {
          progressLineRef.current = new PolylineCtor({
            path: [],
            strokeColor: '#10b981',
            strokeOpacity: 0.95,
            strokeWeight: 6,
            zIndex: 3,
            map,
          });
        }

        routeViewportRef.current = primaryRoute.viewport ?? null;
        if (primaryRoute.viewport && cameraMode === 'overview') {
          const camMap = map as unknown as CameraMapHandle;
          camMap.moveCamera({ tilt: 0, heading: 0 });
          camMap.fitBounds(primaryRoute.viewport);
        }

        const decoded = primaryRoute.path ? buildRouteVertices(primaryRoute.path) : [];
        setRouteVertices(decoded);
        if (!useCustomRoute && decoded.length >= 2) {
          setCorridorRouteVertices(corridor.id, decoded);
        }
        progressRef.current = 0;
        smoothedCamHeadingRef.current = null;
        onDriveProgressSync(0);

        const distanceKm = (primaryRoute.distanceMeters ?? corridor.lengthKm * 1000) / 1000;
        const durationMins = (primaryRoute.durationMillis ?? distanceKm * 0.72 * 60000) / 60000;
        const avgSpeedKmh = durationMins > 0 ? Math.round((distanceKm / durationMins) * 60) : 84;
        setRouteAvgSpeedKmh(avgSpeedKmh);

        const trafficCondition: ComputedRouteStats['trafficCondition'] =
          avgSpeedKmh >= 65
            ? 'Free-Flow'
            : avgSpeedKmh >= 42
            ? 'Moderate Flow'
            : 'Heavy Congestion';

        onRouteStatsChange({
          distanceKm: Number(distanceKm.toFixed(1)),
          durationMins: Math.round(durationMins),
          estimatedTollInr: Number((distanceKm * corridor.tariffPerKmInr).toFixed(2)),
          trafficCondition,
          avgSpeedKmh,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        onRouteStatusChange(false, err instanceof Error ? err.message : 'Unable to compute route.');
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
      });

    return () => {
      cancelled = true;
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      progressLineRef.current?.setMap(null);
      progressLineRef.current = null;
    };
  }, [
    routesLib,
    mapsLib,
    map,
    corridor,
    customOrigin,
    customDestination,
    useCustomRoute,
    onRouteStatsChange,
    onRouteStatusChange,
    onDriveProgressSync,
  ]);

  // Reset camera cleanly when switching back to Overview
  useEffect(() => {
    if (!map || cameraMode !== 'overview') return;
    const camMap = map as unknown as CameraMapHandle;
    camMap.moveCamera({ tilt: 0, heading: 0 });
    if (routeViewportRef.current) {
      camMap.fitBounds(routeViewportRef.current);
    }
  }, [map, cameraMode]);

  // Silky 60fps imperative drive loop (camera + 3D WebGLOverlayView) with throttled ~12Hz React UI sync
  useEffect(() => {
    if (routeVertices.length < 2) return;

    let rafId = 0;
    let lastTs = performance.now();
    let lastReactSync = 0;

    const evaluateActors = (frac: number): VehicleDriveState | null => {
      const heroPose = sampleVerticesAtFraction(routeVertices, frac, corridor);
      if (!heroPose) return null;

      // Nearby 5G V2V traffic actors along the real Google Maps road geometry
      const offsets = [
        { delta: 0.0045, colorHex: 0xd97706 }, // Truck ahead
        { delta: 0.0022, colorHex: 0x059669 }, // Luxury Coach ahead
        { delta: -0.0028, colorHex: 0x991b1b }, // SUV trailing
      ];
      const trafficActors: OverlayVehicleActor[] = [];
      for (const off of offsets) {
        const f = (((frac + off.delta) % 1) + 1) % 1;
        const p = sampleVerticesAtFraction(routeVertices, f, corridor);
        if (p) {
          trafficActors.push({
            position: p.position,
            headingDeg: p.headingDeg,
            isHero: false,
            colorHex: off.colorHex,
          });
        }
      }

      return {
        position: heroPose.position,
        headingDeg: heroPose.headingDeg,
        elapsedKm: heroPose.elapsedKm,
        progress: heroPose.progress,
        nearTunnel: heroPose.nearTunnel,
        trafficActors,
      };
    };

    const tick = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.1);
      lastTs = now;

      if (drivePlaying) {
        const totalKm = routeVertices[routeVertices.length - 1]?.cumKm || corridor.lengthKm;
        const kmPerSecond = (routeAvgSpeedKmh / 3600) * driveSpeedMultiplier;
        progressRef.current = (progressRef.current + (kmPerSecond * dt) / Math.max(1, totalKm)) % 1;
      }

      const vState = evaluateActors(progressRef.current);
      if (vState) {
        overlayStateRef.current = {
          hero: {
            position: vState.position,
            headingDeg: vState.headingDeg,
            isHero: true,
            colorHex: 0x0b0f17,
          },
          traffic: vState.trafficActors,
          inTunnel: vState.nearTunnel,
        };
        overlayCtrlRef.current?.requestRedraw();

        if (map && cameraMode === 'nav_follow') {
          if (smoothedCamHeadingRef.current === null) {
            smoothedCamHeadingRef.current = vState.headingDeg;
          } else {
            smoothedCamHeadingRef.current = lerpAngleDeg(
              smoothedCamHeadingRef.current,
              vState.headingDeg,
              1 - Math.exp(-6 * dt)
            );
          }
          const camHeading = smoothedCamHeadingRef.current;
          const lookAheadCenter = offsetLatLngByMeters(vState.position, camHeading, 75);
          const camMap = map as unknown as CameraMapHandle;
          camMap.moveCamera({
            center: lookAheadCenter,
            heading: camHeading,
            tilt: 58,
            zoom: 17.8,
          });
        }

        if (now - lastReactSync > 80) {
          lastReactSync = now;
          setDomVehicleState(vState);
          onVehicleStateChange(vState);
          onDriveProgressSync(progressRef.current);

          if (progressLineRef.current?.setPath) {
            const totalKm = routeVertices[routeVertices.length - 1]?.cumKm || 1;
            const targetKm = progressRef.current * totalKm;
            const trail: LatLngLiteral[] = [];
            for (let i = 0; i < routeVertices.length; i++) {
              if (routeVertices[i].cumKm <= targetKm) {
                trail.push({ lat: routeVertices[i].lat, lng: routeVertices[i].lng });
              } else {
                break;
              }
            }
            trail.push(vState.position);
            progressLineRef.current.setPath(trail);
          }
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    drivePlaying,
    routeVertices,
    routeAvgSpeedKmh,
    driveSpeedMultiplier,
    corridor,
    map,
    cameraMode,
    onDriveProgressSync,
    onVehicleStateChange,
  ]);

  const handleMarkerClick = useCallback(
    (cp: CorridorCheckpoint, markerEl: MarkerAnchorHandle | null) => {
      setSelectedCheckpoint(cp);
      setAnchorMarker(markerEl);
    },
    []
  );

  return (
    <>
      {!useCustomRoute &&
        corridor.checkpoints.map((cp) => {
          const pinStyle =
            cp.kind === 'tunnel'
              ? { bg: '#f59e0b', border: '#b45309', glyph: 'IMU' }
              : cp.kind === 'v2x'
              ? { bg: '#0ea5e9', border: '#0369a1', glyph: '5G' }
              : cp.kind === 'entry'
              ? { bg: '#10b981', border: '#047857', glyph: 'IN' }
              : { bg: '#06b6d4', border: '#0e7490', glyph: 'OUT' };

          return (
            <CheckpointMarker
              key={cp.id}
              checkpoint={cp}
              pinStyle={pinStyle}
              onSelect={handleMarkerClick}
            />
          );
        })}

      {/* High-craft shaded 2D/isometric markers when Satellite/Hybrid imagery is active */}
      {!isVectorMap && domVehicleState && (
        <>
          {domVehicleState.trafficActors.map((actor, idx) => (
            <AdvancedMarker
              key={`traffic-${idx}`}
              position={actor.position}
              title="5G V2V Connected Highway Vehicle"
            >
              <div style={{ transform: `rotate(${actor.headingDeg}deg)` }}>
                <VehicleMarkerSvg
                  size="sm"
                  isHero={false}
                  bodyColor={`#${actor.colorHex.toString(16).padStart(6, '0')}`}
                />
              </div>
            </AdvancedMarker>
          ))}
          <AdvancedMarker
            position={domVehicleState.position}
            title={`VW Virtus GT Black (${Math.round(domVehicleState.headingDeg)}°)`}
            zIndex={50}
          >
            <div style={{ transform: `rotate(${domVehicleState.headingDeg}deg)` }}>
              <VehicleMarkerSvg
                size="md"
                inTunnel={domVehicleState.nearTunnel}
                isHero={true}
              />
            </div>
          </AdvancedMarker>
        </>
      )}

      {selectedCheckpoint && anchorMarker && (
        <InfoWindow anchor={anchorMarker} onCloseClick={() => setSelectedCheckpoint(null)}>
          <div className="max-w-[250px] p-1 text-slate-900 space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-cyan-700">
              {selectedCheckpoint.gnssQuality}
            </p>
            <h4 className="text-sm font-bold text-slate-950">{selectedCheckpoint.label}</h4>
            <p className="text-xs text-slate-700 leading-relaxed">{selectedCheckpoint.detail}</p>
            <button
              type="button"
              onClick={() =>
                onInspectStreetView(
                  selectedCheckpoint.position,
                  0,
                  selectedCheckpoint.label
                )
              }
              className="w-full mt-1 py-1.5 px-2.5 rounded-md bg-slate-900 text-white text-[11px] font-medium hover:bg-slate-800 transition-colors"
            >
              Inspect Real Google Street View Here
            </button>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

interface CheckpointMarkerProps {
  checkpoint: CorridorCheckpoint;
  pinStyle: { bg: string; border: string; glyph: string };
  onSelect: (cp: CorridorCheckpoint, marker: MarkerAnchorHandle | null) => void;
}

const CheckpointMarker: React.FC<CheckpointMarkerProps> = ({
  checkpoint,
  pinStyle,
  onSelect,
}) => {
  const [markerRef, setMarkerRef] = useState<MarkerAnchorHandle | null>(null);

  return (
    <AdvancedMarker
      ref={setMarkerRef as unknown as React.Ref<never>}
      position={checkpoint.position}
      title={checkpoint.label}
      onClick={() => onSelect(checkpoint, markerRef)}
    >
      <Pin
        background={pinStyle.bg}
        borderColor={pinStyle.border}
        glyphColor="#ffffff"
        glyphText={pinStyle.glyph}
      />
    </AdvancedMarker>
  );
};

interface StreetViewOverlayProps {
  visible: boolean;
  target: { location: LatLngLiteral; headingDeg: number; label: string } | null;
  onClose: () => void;
}

const StreetViewOverlay: React.FC<StreetViewOverlayProps> = ({
  visible,
  target,
  onClose,
}) => {
  const streetViewLib = useMapsLibrary('streetView');
  const panoContainerRef = useRef<HTMLDivElement | null>(null);
  const panoInstanceRef = useRef<StreetViewPanoramaHandle | null>(null);
  const serviceRef = useRef<StreetViewServiceHandle | null>(null);

  const [svStatus, setSvStatus] = useState<'idle' | 'loading' | 'ready' | 'unavailable'>('idle');
  const [svDescription, setSvDescription] = useState<string>('');

  useEffect(() => {
    if (!visible || !streetViewLib || !target || !panoContainerRef.current) return;

    const svLib = streetViewLib as unknown as {
      StreetViewService: new () => StreetViewServiceHandle;
      StreetViewPanorama: new (
        el: HTMLElement,
        opts: {
          visible?: boolean;
          addressControl?: boolean;
          linksControl?: boolean;
          panControl?: boolean;
          enableCloseButton?: boolean;
          motionTracking?: boolean;
          motionTrackingControl?: boolean;
        }
      ) => StreetViewPanoramaHandle;
    };

    if (!serviceRef.current) {
      serviceRef.current = new svLib.StreetViewService();
    }

    let cancelled = false;
    setSvStatus('loading');

    serviceRef.current
      .getPanorama({
        location: target.location,
        radius: 650,
        preference: 'NEAREST',
        source: 'OUTDOOR',
      })
      .then(({ data }) => {
        if (cancelled) return;
        const loc = data?.location;
        if (!loc?.pano || !panoContainerRef.current) {
          setSvStatus('unavailable');
          return;
        }

        if (!panoInstanceRef.current) {
          panoInstanceRef.current = new svLib.StreetViewPanorama(panoContainerRef.current, {
            visible: true,
            addressControl: true,
            linksControl: true,
            panControl: true,
            enableCloseButton: false,
            motionTracking: false,
            motionTrackingControl: false,
          });
        }

        panoInstanceRef.current.setPano(loc.pano);
        panoInstanceRef.current.setPov({ heading: target.headingDeg, pitch: 2 });
        panoInstanceRef.current.setVisible(true);
        setSvDescription(loc.description || target.label);
        setSvStatus('ready');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setSvStatus('unavailable');
      });

    return () => {
      cancelled = true;
    };
  }, [visible, streetViewLib, target]);

  if (!visible) return null;

  return (
    <div className="absolute bottom-4 right-4 z-20 w-[330px] sm:w-[400px] rounded-xl border border-white/15 bg-[#0B0F17]/95 shadow-2xl overflow-hidden">
      <div className="px-3 py-2 border-b border-white/10 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold text-cyan-400">Real Google Street View</p>
          <p className="text-xs text-white font-medium truncate">
            {svDescription || target?.label || 'Highway Roadside View'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800"
          aria-label="Close Street View"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="relative w-full h-[215px] min-w-[200px] min-h-[200px] bg-slate-950">
        <div ref={panoContainerRef} className="w-full h-full" />

        {svStatus === 'loading' && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950/85 text-xs text-slate-300">
            Fetching photographed highway Street View...
          </div>
        )}
        {svStatus === 'unavailable' && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950/92 p-4 text-center">
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-amber-300">
                No Outdoor Street View Capture Here
              </p>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Click any checkpoint marker or urban interchange on the map to inspect real
                photographed Indian highway imagery.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const ApiStatusBanner: React.FC = () => {
  const isLoaded = useApiIsLoaded();
  const status = useApiLoadingStatus();

  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className="px-3 py-2 rounded-lg bg-red-950/70 border border-red-500/40 text-xs text-red-200">
        Unable to initialize Google Maps SDK. Verify API key permissions and network access.
      </div>
    );
  }
  if (!isLoaded) {
    return (
      <div className="px-3 py-2 rounded-lg bg-slate-900/80 border border-white/10 text-xs text-slate-300">
        Loading Google Maps Platform highway layer...
      </div>
    );
  }
  return null;
};

export const GoogleMapsCorridorAnalyzer: React.FC<GoogleMapsCorridorAnalyzerProps> = ({
  selectedCorridor,
  onSelectCorridor,
  onLaunchIn3D,
}) => {
  const [mapTypeId, setMapTypeId] = useState<MapTypeOption>('hybrid');
  const [cameraMode, setCameraMode] = useState<MapCameraMode>('overview');
  const [trafficEnabled, setTrafficEnabled] = useState(true);
  const [useCustomRoute, setUseCustomRoute] = useState(false);
  const [customOriginInput, setCustomOriginInput] = useState('Gurugram, Haryana');
  const [customDestinationInput, setCustomDestinationInput] = useState('Jaipur, Rajasthan');
  const [activeCustomOrigin, setActiveCustomOrigin] = useState('');
  const [activeCustomDestination, setActiveCustomDestination] = useState('');

  const [drivePlaying, setDrivePlaying] = useState(true);
  const [driveSpeedMultiplier, setDriveSpeedMultiplier] = useState(25);
  const [driveProgress, setDriveProgress] = useState(0);
  const [seekProgress, setSeekProgress] = useState(0);
  const [progressSeekNonce, setProgressSeekNonce] = useState(0);
  const [vehicleState, setVehicleState] = useState<VehicleDriveState | null>(null);
  const [vector3DActive, setVector3DActive] = useState(false);

  const [streetViewOpen, setStreetViewOpen] = useState(false);
  const [streetViewTarget, setStreetViewTarget] = useState<{
    location: LatLngLiteral;
    headingDeg: number;
    label: string;
  } | null>(null);

  const [routeStats, setRouteStats] = useState<ComputedRouteStats | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);

  // Authoritative Backend Road-Segment Engine State
  const [backendCorridor, setBackendCorridor] = useState<CorridorConfig | null>(null);
  const [backendSegments, setBackendSegments] = useState<RoadSegment[]>([]);
  const [backendSession, setBackendSession] = useState<TollSegmentSession | null>(null);
  const [activeDemoScenario, setActiveDemoScenario] = useState<DemoScenarioKind>('full_60km_and_exit');
  const [demoReplaying, setDemoReplaying] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const demoCancelRef = useRef<boolean>(false);

  const loadBackendNetwork = useCallback(async () => {
    try {
      const data = await fetchCorridorNetwork(selectedCorridor.id);
      setBackendCorridor(data.corridor);
      setBackendSegments(data.segments);
    } catch {
      // Offline standalone fallback without backend daemon
    }
  }, [selectedCorridor.id]);

  useEffect(() => {
    demoCancelRef.current = true;
    setDemoReplaying(false);
    setBackendSession(null);
    void loadBackendNetwork();
  }, [loadBackendNetwork]);

  const runAuthoritativeScenario = useCallback(
    async (kind: DemoScenarioKind) => {
      demoCancelRef.current = true;
      await new Promise((r) => setTimeout(r, 30));
      demoCancelRef.current = false;
      setActiveDemoScenario(kind);
      setDemoReplaying(true);
      setDrivePlaying(false);

      try {
        const trace: DemoTracePoint[] = await fetchDemoScenarioTrace(selectedCorridor.id, kind);
        const sessionId = `ui_${selectedCorridor.id}_${kind}_${Date.now().toString().slice(-6)}`;
        let simTimestampMs = Date.now();
        let prevPt: DemoTracePoint | null = null;

        for (let i = 0; i < trace.length; i++) {
          if (demoCancelRef.current) return;
          const pt = trace[i];
          if (prevPt) {
            // Advance timestamp plausibly so speed/teleport checks match authentic travel time
            const dLat = (pt.lat - prevPt.lat) * 111.32;
            const dLng = (pt.lng - prevPt.lng) * 111.32 * Math.cos((pt.lat * Math.PI) / 180);
            const approxKm = Math.sqrt(dLat * dLat + dLng * dLng);
            const deltaMs = Math.max(1200, Math.round((approxKm / Math.max(15, pt.speed_kmh)) * 3_600_000));
            simTimestampMs += deltaMs;
          }
          prevPt = pt;

          const update = await sendTelemetryUpdate({
            session_id: sessionId,
            vehicle_id: 'TN 01 GT 4821',
            vehicle_category: 'LMV_CAR',
            corridor_id: selectedCorridor.id,
            timestamp_ms: simTimestampMs,
            lat: pt.lat,
            lng: pt.lng,
            heading_deg: pt.heading_deg,
            speed_kmh: pt.speed_kmh,
            accuracy_m: pt.accuracy_m,
            imu_yaw_rate_dps: pt.expected_road.includes('RAMP') ? 14 : 0.4,
            gnss_satellites: 14,
            source: 'SIMULATION',
          });

          setBackendSession(update.session);
          setVehicleState({
            position: { lat: update.session.current_lat, lng: update.session.current_lng },
            headingDeg: update.session.current_heading_deg,
            elapsedKm: update.session.tollable_distance_km,
            progress: Math.min(1, i / Math.max(1, trace.length - 1)),
            nearTunnel: update.match.classification === 'UNDERPASS',
            trafficActors: [],
          });
          setDriveProgress(i / Math.max(1, trace.length - 1));
          await new Promise((r) => setTimeout(r, 95));
        }

        if (!demoCancelRef.current && kind === 'early_exit_42km') {
          const closed = await closeTollSession(sessionId, 'HIGHWAY_EXIT_CLOSED');
          setBackendSession(closed.session);
        }
      } catch (err) {
        setRouteError(err instanceof Error ? err.message : 'Unable to execute backend scenario');
      } finally {
        if (!demoCancelRef.current) {
          setDemoReplaying(false);
        }
      }
    },
    [selectedCorridor.id]
  );

  // Sync manual fallback scrubbing/drive loop onto live backend engine when in Network Graph mode
  useEffect(() => {
    if (!useCustomRoute && backendSegments.length > 0 && !backendSession && !demoReplaying) {
      void runAuthoritativeScenario('full_60km_and_exit');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backendSegments.length, useCustomRoute]);

  const handleRouteStatusChange = useCallback((loading: boolean, error: string | null) => {
    setRouteLoading(loading);
    setRouteError(error);
  }, []);

  const handleInspectStreetView = useCallback(
    (location: LatLngLiteral, headingDeg: number, label: string) => {
      setStreetViewTarget({ location, headingDeg, label });
      setStreetViewOpen(true);
    },
    []
  );

  const handleToggleCarStreetView = () => {
    if (streetViewOpen) {
      setStreetViewOpen(false);
      return;
    }
    const targetLoc = vehicleState?.position ?? selectedCorridor.origin;
    const targetHeading = vehicleState?.headingDeg ?? 0;
    handleInspectStreetView(targetLoc, targetHeading, `${selectedCorridor.code} Roadside`);
  };

  const handleComputeCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customOriginInput.trim() || !customDestinationInput.trim()) return;
    setActiveCustomOrigin(customOriginInput.trim());
    setActiveCustomDestination(customDestinationInput.trim());
    setUseCustomRoute(true);
  };

  const handleScrub = (nextVal: number) => {
    setDriveProgress(nextVal);
    setSeekProgress(nextVal);
    setProgressSeekNonce((n) => n + 1);
  };

  const savingsAnalysis = useMemo(() => {
    const totalKm = routeStats?.distanceKm ?? selectedCorridor.lengthKm;
    const gnssPerKm = selectedCorridor.tariffPerKmInr;
    const congestionFactor =
      routeStats?.trafficCondition === 'Heavy Congestion'
        ? 0.68
        : routeStats?.trafficCondition === 'Moderate Flow'
        ? 0.52
        : 0.38;

    const slabSizeKm = 60;
    const plazaSlabFee = slabSizeKm * gnssPerKm * 1.12;
    const fractions = [0.2, 0.4, 0.6, 0.8, 1.0];

    const series = fractions.map((frac) => {
      const distKm = Math.max(12, Math.round(totalKm * frac));
      const plazasCrossed = Math.max(1, Math.ceil(distKm / slabSizeKm));
      const manualPlazaPerKm = Number(
        ((plazasCrossed * plazaSlabFee) / distKm + congestionFactor).toFixed(2)
      );
      const pureGnssPerKm = Number(gnssPerKm.toFixed(2));
      const savingsPerKm = Number(Math.max(0, manualPlazaPerKm - pureGnssPerKm).toFixed(2));

      return {
        segment: `${distKm} km`,
        manualPerKm: manualPlazaPerKm,
        gnssPerKm: pureGnssPerKm,
        savingsPerKm,
      };
    });

    const fullRoutePoint = series[series.length - 1];
    const avgSavingsPerKm = Number(
      (series.reduce((acc, p) => acc + p.savingsPerKm, 0) / series.length).toFixed(2)
    );
    const totalSavingsInr = Number((fullRoutePoint.savingsPerKm * totalKm).toFixed(0));
    const savingsPct = Math.round(
      (fullRoutePoint.savingsPerKm / fullRoutePoint.manualPerKm) * 100
    );

    return {
      series,
      totalKm,
      avgSavingsPerKm,
      fullRouteSavingsPerKm: fullRoutePoint.savingsPerKm,
      totalSavingsInr,
      savingsPct,
    };
  }, [routeStats, selectedCorridor]);

  const liveDistanceKm = backendSession
    ? backendSession.tollable_distance_km
    : vehicleState?.elapsedKm ?? 0;
  const liveNonTollableKm = backendSession?.non_tollable_distance_km ?? 0;
  const effectiveTariffRate =
    backendCorridor?.tariff_per_km_inr ?? selectedCorridor.tariffPerKmInr;
  const liveTollInr = backendSession
    ? backendSession.final_toll_inr ?? backendSession.calculated_toll_inr
    : liveDistanceKm * effectiveTariffRate;

  return (
    <div className="w-full h-full pt-10 lg:pt-0 bg-[#0B0F17] flex flex-col lg:flex-row overflow-hidden">
      {/* Left Corridor, Road-Segment Engine & Traffic Flow Sidebar */}
      <aside className="w-full lg:w-[410px] xl:w-[440px] shrink-0 h-[44%] lg:h-full border-b lg:border-b-0 lg:border-r border-white/10 bg-[#0C121D] flex flex-col overflow-hidden">
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-cyan-400">
                Satellite Corridor &amp; Toll Engine
              </p>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                LIVE SYNC
              </span>
            </div>
            <h2 className="font-display text-lg font-bold text-white mt-0.5 leading-snug">
              Road-Segment Tracking &amp; Telemetry
            </h2>
          </div>

          {/* Authoritative Road-Segment Engine State & Demo Scenarios (Primary Visibility) */}
          <div className="rounded-xl border border-emerald-500/35 bg-[#081519]/95 p-3.5 space-y-3 shadow-lg">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                <Receipt className="w-3.5 h-3.5 text-emerald-400" />
                Toll State Machine
              </span>
              <span
                className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-semibold ${
                  backendSession?.toll_tracking_active
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    : 'bg-slate-800 text-slate-300 border border-white/15'
                }`}
              >
                {backendSession?.toll_tracking_active
                  ? 'TOLL TRACKING ON'
                  : backendSession?.state === 'PAYMENT_SUCCESS'
                  ? 'PAID · STOPPED'
                  : 'TOLL TRACKING STOPPED'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="rounded-lg bg-slate-950/80 p-2 border border-white/8">
                <span className="block text-[9px] uppercase tracking-wider text-slate-400">Tollable Highway</span>
                <span className="font-mono-tabular text-sm font-bold text-emerald-400">
                  {liveDistanceKm.toFixed(2)} km
                </span>
              </div>
              <div className="rounded-lg bg-slate-950/80 p-2 border border-white/8">
                <span className="block text-[9px] uppercase tracking-wider text-slate-400">Non-Tollable Free</span>
                <span className="font-mono-tabular text-sm font-bold text-slate-300">
                  {liveNonTollableKm.toFixed(2)} km
                </span>
              </div>
              <div className="rounded-lg bg-slate-950/80 p-2 border border-white/8">
                <span className="block text-[9px] uppercase tracking-wider text-slate-400">Matched Road</span>
                <span className="font-mono text-[10px] font-semibold text-cyan-300 truncate block mt-0.5">
                  {backendSession?.matched_classification ?? 'AWAITING_LOCK'}
                </span>
              </div>
              <div className="rounded-lg bg-slate-950/80 p-2 border border-white/8">
                <span className="block text-[9px] uppercase tracking-wider text-slate-400">
                  Toll Charge (@₹{effectiveTariffRate}/km)
                </span>
                <span className="font-mono-tabular text-sm font-bold text-emerald-300">
                  ₹{liveTollInr.toFixed(2)}
                </span>
              </div>
            </div>

            {backendSession && (
              <div className="rounded-lg bg-slate-950/70 border border-white/8 px-2.5 py-2 space-y-1 text-[10px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">Engine State:</span>
                  <span className="font-mono text-amber-300 font-semibold">{backendSession.state}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">Payment Receipt:</span>
                  <span
                    className={`font-mono font-semibold ${
                      backendSession.payment_status === 'SUCCESS'
                        ? 'text-emerald-400'
                        : 'text-slate-300'
                    }`}
                  >
                    {backendSession.payment_status}
                    {backendSession.latest_receipt_id ? ` · ${backendSession.latest_receipt_id}` : ''}
                  </span>
                </div>
                <p className="text-[10px] text-slate-400 leading-snug pt-0.5">{backendSession.state_reason}</p>
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5 pt-0.5">
              {[
                { id: 'full_60km_and_exit' as const, label: '60 km Full + Exit (₹120)' },
                { id: 'early_exit_42km' as const, label: '42 km Early Exit (₹84)' },
                { id: 'parallel_service_road' as const, label: 'Service Road Only (₹0)' },
                { id: 'overpass_crossing' as const, label: 'L1 Flyover Cross (₹0)' },
                { id: 'exit_and_reentry' as const, label: 'Exit 15 & Re-Enter 22' },
              ].map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => void runAuthoritativeScenario(sc.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-[10px] font-medium border text-left transition-all ${
                    activeDemoScenario === sc.id
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200 shadow-sm shadow-cyan-950/40'
                      : 'bg-slate-900/80 border-white/10 text-slate-300 hover:bg-slate-800 hover:border-white/20'
                  }`}
                >
                  {sc.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setAdminOpen(true)}
                className="px-2.5 py-1.5 rounded-lg text-[10px] font-semibold border border-amber-500/40 bg-amber-500/12 text-amber-200 hover:bg-amber-500/22 flex items-center gap-1.5 transition-colors"
              >
                <SlidersHorizontal className="w-3 h-3 shrink-0" />
                <span>Admin &amp; Receipts</span>
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-300">
                Notified National Highway Corridors
              </span>
              <span className="text-[11px] text-slate-500">{INDIAN_HIGHWAY_CORRIDORS.length} Active</span>
            </div>

            <div className="space-y-1.5">
              {INDIAN_HIGHWAY_CORRIDORS.map((corridor) => {
                const isSelected = !useCustomRoute && selectedCorridor.id === corridor.id;
                return (
                  <button
                    key={corridor.id}
                    type="button"
                    onClick={() => {
                      setUseCustomRoute(false);
                      setCameraMode('overview');
                      onSelectCorridor(corridor);
                    }}
                    className={`w-full text-left rounded-xl px-3 py-2.5 border transition-colors ${
                      isSelected
                        ? 'bg-cyan-950/50 border-cyan-500/50 text-white'
                        : 'bg-slate-900/60 border-white/8 text-slate-300 hover:border-white/20 hover:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-tabular text-[11px] font-semibold text-cyan-300">
                        {corridor.code}
                      </span>
                      <span className="font-mono-tabular text-[11px] text-emerald-400">
                        ₹{corridor.tariffPerKmInr.toFixed(2)}/km
                      </span>
                    </div>
                    <p className="text-xs font-semibold mt-0.5 truncate">{corridor.name}</p>
                    <p className="text-[10px] text-slate-400 mt-0.5 truncate">
                      {corridor.originLabel} · {corridor.lengthKm} km
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <form
            onSubmit={handleComputeCustom}
            className="rounded-xl border border-white/10 bg-slate-900/50 p-3.5 space-y-2.5"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-200 flex items-center gap-1.5">
                <RouteIcon className="w-3.5 h-3.5 text-cyan-400" />
                <span>Custom Highway Route Check</span>
              </span>
              {useCustomRoute && (
                <button
                  type="button"
                  onClick={() => setUseCustomRoute(false)}
                  className="text-[11px] text-cyan-400 hover:underline"
                >
                  Reset to Corridor
                </button>
              )}
            </div>
            <input
              type="text"
              value={customOriginInput}
              onChange={(e) => setCustomOriginInput(e.target.value)}
              placeholder="Origin city or highway junction"
              className="w-full rounded-lg bg-[#0B0F17] border border-white/10 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
            />
            <input
              type="text"
              value={customDestinationInput}
              onChange={(e) => setCustomDestinationInput(e.target.value)}
              placeholder="Destination city or interchange"
              className="w-full rounded-lg bg-[#0B0F17] border border-white/10 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
            />
            <button
              type="submit"
              className="w-full py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white transition-colors"
            >
              Compute Highway Route &amp; Toll Estimate
            </button>
          </form>

          <div className="rounded-xl border border-white/10 bg-slate-900/60 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                <Activity className="w-4 h-4 text-cyan-400" />
                <span>Integrated Traffic Flow Analysis</span>
              </span>

              <button
                type="button"
                onClick={() => setTrafficEnabled((v) => !v)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                  trafficEnabled
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                    : 'bg-slate-800 text-slate-400 border-white/10'
                }`}
              >
                {trafficEnabled ? 'Traffic Layer On' : 'Traffic Layer Off'}
              </button>
            </div>

            {routeLoading && (
              <p className="text-xs text-slate-400">Computing route geometry &amp; travel time...</p>
            )}
            {routeError && <p className="text-xs text-amber-300">{routeError}</p>}

            {routeStats && !routeLoading && (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <span className="block text-[11px] text-slate-400">Route Distance</span>
                  <span className="font-mono-tabular text-base font-semibold text-white">
                    {routeStats.distanceKm} km
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-400">Travel Time</span>
                  <span className="font-mono-tabular text-base font-semibold text-white">
                    {Math.floor(routeStats.durationMins / 60)}h {routeStats.durationMins % 60}m
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-400">Traffic Flow</span>
                  <span
                    className={`text-xs font-semibold ${
                      routeStats.trafficCondition === 'Free-Flow'
                        ? 'text-emerald-400'
                        : routeStats.trafficCondition === 'Moderate Flow'
                        ? 'text-amber-400'
                        : 'text-red-400'
                    }`}
                  >
                    {routeStats.trafficCondition} ({routeStats.avgSpeedKmh} km/h)
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-400">Est. GNSS Toll</span>
                  <span className="font-mono-tabular text-base font-semibold text-emerald-400">
                    ₹{routeStats.estimatedTollInr.toFixed(2)}
                  </span>
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-white/10 flex items-center justify-between text-[11px] text-slate-400">
              <span className="flex items-center gap-1">
                <Radio className="w-3.5 h-3.5 text-sky-400" />
                <span>5G V2X Coverage: {selectedCorridor.v2xCoveragePercent}%</span>
              </span>
              <span className="flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>Map-Match: 99.4%</span>
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-slate-900/60 p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <TrendingDown className="w-4 h-4 text-emerald-400" />
                  <span>Projected Cost Savings / km</span>
                </span>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Pure GNSS vs Manual Toll Plaza ({savingsAnalysis.totalKm} km route)
                </p>
              </div>
              <div className="text-right shrink-0">
                <span className="font-mono-tabular text-sm font-semibold text-emerald-400 block">
                  -₹{savingsAnalysis.avgSavingsPerKm.toFixed(2)}/km
                </span>
                <span className="font-mono-tabular text-[11px] text-slate-400">
                  {savingsAnalysis.savingsPct}% saved · ₹{savingsAnalysis.totalSavingsInr} total
                </span>
              </div>
            </div>

            <div className="w-full h-[178px]">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={savingsAnalysis.series}
                  margin={{ top: 6, right: 6, left: -20, bottom: 0 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="rgba(148,163,184,0.12)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="segment"
                    tick={{ fill: '#94a3b8', fontSize: 10 }}
                    axisLine={{ stroke: 'rgba(148,163,184,0.2)' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: '#94a3b8', fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v: number) => `₹${v}`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0B0F17',
                      border: '1px solid rgba(255,255,255,0.14)',
                      borderRadius: '8px',
                      fontSize: '11px',
                      color: '#f1f5f9',
                    }}
                    formatter={(value: unknown, name: unknown) => {
                      const num = typeof value === 'number' ? value.toFixed(2) : String(value);
                      const label =
                        name === 'manualPerKm'
                          ? 'Manual Plaza'
                          : name === 'gnssPerKm'
                          ? 'Pure GNSS + 5G V2X'
                          : 'Net Savings';
                      return [`₹${num}/km`, label];
                    }}
                  />
                  <Bar
                    dataKey="manualPerKm"
                    name="manualPerKm"
                    fill="#f59e0b"
                    radius={[3, 3, 0, 0]}
                    barSize={12}
                  />
                  <Bar
                    dataKey="gnssPerKm"
                    name="gnssPerKm"
                    fill="#06b6d4"
                    radius={[3, 3, 0, 0]}
                    barSize={12}
                  />
                  <Line
                    type="monotone"
                    dataKey="savingsPerKm"
                    name="savingsPerKm"
                    stroke="#10b981"
                    strokeWidth={2}
                    dot={{ r: 3, fill: '#10b981', strokeWidth: 0 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1 border-t border-white/8">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" />
                <span>Manual Plaza</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-cyan-500 inline-block" />
                <span>Pure GNSS</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-emerald-500 inline-block" />
                <span>Savings/km</span>
              </span>
            </div>
          </div>

        </div>

        {/* Sticky Sidebar Footer CTA */}
        <div className="p-3.5 border-t border-white/10 bg-[#0A0F18]/95 shrink-0">
          <button
            type="button"
            onClick={onLaunchIn3D}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs transition-colors shadow-lg shadow-cyan-950/40"
          >
            <Compass className="w-4 h-4" />
            <span>Sync Corridor &amp; Launch 3D Simulation</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Right Interactive Road-Network / Google Map Viewport */}
      <div className="relative flex-1 h-[56%] lg:h-full min-h-[320px]">
        {!GOOGLE_MAPS_API_KEY ? (
          <>
            <CorridorNetworkCanvas
              corridor={backendCorridor}
              segments={backendSegments}
              session={backendSession}
              vehiclePos={vehicleState?.position ?? null}
              vehicleHeadingDeg={vehicleState?.headingDeg ?? 180}
              accuracyMeters={backendSession?.uncertainty_radius_m ?? 3.2}
            />

            {/* Floating Live Authoritative Telemetry Bar (Network / Satellite Mode) */}
            <div className="absolute bottom-3 left-3 z-20 w-[min(550px,calc(100%-1.5rem))] rounded-2xl border border-white/15 bg-[#090D14]/90 backdrop-blur-md p-3 shadow-2xl space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div
                    className={`mt-0.5 p-1.5 rounded-lg border ${
                      backendSession?.toll_tracking_active
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                        : 'bg-amber-500/15 border-amber-500/40 text-amber-400'
                    }`}
                  >
                    <Car className="w-4 h-4 shrink-0" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate">
                      {backendSession?.matched_segment_name ?? `${selectedCorridor.name} · Connecting...`}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <span className="px-1.5 py-0.5 rounded bg-slate-800/90 border border-white/10 font-mono text-[10px] text-cyan-300 font-semibold">
                        {backendSession?.matched_classification ?? 'UNKNOWN'}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-800/90 border border-white/10 font-mono text-[10px] text-amber-300 font-semibold">
                        {backendSession?.state ?? 'IDLE'}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className="font-mono-tabular text-base font-bold text-emerald-400 block leading-tight">
                    ₹{liveTollInr.toFixed(2)}
                  </span>
                  <span className="font-mono-tabular text-[10px] text-slate-300 whitespace-nowrap">
                    Toll: {liveDistanceKm.toFixed(2)} km · Free: {liveNonTollableKm.toFixed(2)} km
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono-tabular text-slate-300 pt-2 border-t border-white/10">
                <span className="flex items-center gap-1.5">
                  <span className="text-slate-400">TRACKING:</span>
                  <strong className={backendSession?.toll_tracking_active ? 'text-emerald-400' : 'text-slate-200'}>
                    {backendSession?.toll_tracking_active ? 'ACTIVE (TOLLABLE)' : 'STOPPED (₹0/km)'}
                  </strong>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="text-slate-400">PAYMENT:</span>
                  <strong className="text-emerald-300">
                    {backendSession?.payment_status ?? 'NONE'}
                    {backendSession?.latest_receipt_id ? ` · ${backendSession.latest_receipt_id}` : ''}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => void runAuthoritativeScenario(activeDemoScenario)}
                  className="px-2.5 py-1 rounded-lg bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400 transition-colors flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Replay</span>
                </button>
              </div>
            </div>
          </>
        ) : (
          <APIProvider apiKey={GOOGLE_MAPS_API_KEY} language="en" region="IN">
            <div className="absolute top-3 left-3 right-3 z-10 pointer-events-none flex flex-wrap items-start justify-between gap-2">
              <div className="pointer-events-auto flex flex-wrap items-center gap-2">
                <ApiStatusBanner />

                {/* Map Layer Mode Switcher */}
                <div className="flex items-center gap-1 rounded-lg bg-[#0E1420]/95 border border-white/15 p-1 shadow-lg">
                  <Layers className="w-3.5 h-3.5 text-cyan-400 ml-1.5 mr-0.5" />
                  {(['roadmap', 'satellite', 'hybrid', 'terrain'] as MapTypeOption[]).map(
                    (mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setMapTypeId(mode)}
                        className={`px-2 py-1 rounded-md text-[11px] capitalize font-medium transition-colors ${
                          mapTypeId === mode
                            ? 'bg-cyan-500 text-slate-950 font-semibold'
                            : 'text-slate-300 hover:text-white hover:bg-slate-800'
                        }`}
                      >
                        {mode === 'roadmap' ? 'Vector 3D' : mode}
                      </button>
                    )
                  )}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setCameraMode((m) => (m === 'overview' ? 'nav_follow' : 'overview'))
                  }
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border shadow-lg transition-colors ${
                    cameraMode === 'nav_follow'
                      ? 'bg-cyan-500 text-slate-950 border-cyan-400 font-semibold'
                      : 'bg-[#0E1420]/95 text-slate-200 border-white/15 hover:bg-slate-800'
                  }`}
                >
                  <Navigation className="w-3.5 h-3.5" />
                  <span>
                    {cameraMode === 'nav_follow' ? '3D Chase On' : '3D Chase Follow'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleCarStreetView}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border shadow-lg transition-colors ${
                    streetViewOpen
                      ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-semibold'
                      : 'bg-[#0E1420]/95 text-slate-200 border-white/15 hover:bg-slate-800'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Real Street View</span>
                </button>

                {vector3DActive && (
                  <span className="px-2 py-1 rounded-md bg-cyan-950/85 border border-cyan-500/40 text-[10px] font-mono text-cyan-300 shadow-lg">
                    WebGL 3D Vehicles Active
                  </span>
                )}
              </div>

              <div className="pointer-events-auto ml-auto hidden xl:flex rounded-lg bg-[#0E1420]/95 border border-white/12 px-3 py-1.5 text-[11px] text-slate-300 items-center gap-3 shadow-lg">
                <span className="flex items-center gap-1.5">
                  <TrafficCone className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Green: Free-Flow</span>
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-amber-300">Amber: Moderate</span>
                <span aria-hidden="true">·</span>
                <span className="text-red-400">Red: Congested</span>
              </div>
            </div>

            <GoogleMapView
              style={{ width: '100%', height: '100%' }}
              defaultCenter={selectedCorridor.center}
              defaultZoom={selectedCorridor.zoom}
              mapId="DEMO_MAP_ID"
              renderingType="VECTOR"
              mapTypeId={mapTypeId}
              gestureHandling="greedy"
              colorScheme={mapTypeId === 'roadmap' || mapTypeId === 'terrain' ? 'DARK' : 'FOLLOW_SYSTEM'}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            >
              <InnerMapContent
                corridor={selectedCorridor}
                customOrigin={activeCustomOrigin}
                customDestination={activeCustomDestination}
                useCustomRoute={useCustomRoute}
                trafficEnabled={trafficEnabled}
                cameraMode={cameraMode}
                drivePlaying={drivePlaying}
                driveSpeedMultiplier={driveSpeedMultiplier}
                externalProgress={seekProgress}
                progressSeekNonce={progressSeekNonce}
                onDriveProgressSync={setDriveProgress}
                onVehicleStateChange={setVehicleState}
                onRouteStatsChange={setRouteStats}
                onRouteStatusChange={handleRouteStatusChange}
                onInspectStreetView={handleInspectStreetView}
                onVectorOverlayActiveChange={setVector3DActive}
                backendSegments={backendSegments}
                backendSession={backendSession}
              />
            </GoogleMapView>

            {/* Bottom-Left Live Google Maps Highway Drive Telemetry Bar */}
            <div className="absolute bottom-4 left-4 z-10 w-[min(470px,calc(100%-2rem))] rounded-xl border border-white/15 bg-[#0B0F17]/95 p-3 shadow-2xl space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Car
                    className={`w-4 h-4 shrink-0 ${
                      vehicleState?.nearTunnel ? 'text-amber-400' : 'text-cyan-400'
                    }`}
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate">
                      VW Virtus GT (Black) ·{' '}
                      {vehicleState?.nearTunnel ? 'Tunnel IMU Dead-Reckoning' : 'Road-Snapped GNSS'}
                    </p>
                    <p className="font-mono-tabular text-[11px] text-slate-400 truncate">
                      {vehicleState
                        ? `${vehicleState.position.lat.toFixed(4)}°N, ${vehicleState.position.lng.toFixed(
                            4
                          )}°E · HDG ${Math.round(vehicleState.headingDeg)}°`
                        : 'Acquiring highway geometry...'}
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <span className="font-mono-tabular text-sm font-semibold text-emerald-400 block">
                    ₹{liveTollInr.toFixed(2)}
                  </span>
                  <span className="font-mono-tabular text-[11px] text-slate-400">
                    {liveDistanceKm.toFixed(1)} / {routeStats?.distanceKm ?? selectedCorridor.lengthKm} km
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 text-[10px] font-mono-tabular text-slate-300 pt-1.5 border-t border-white/10">
                <span>
                  OBU RF: <strong className="text-cyan-300">{vehicleState?.nearTunnel ? '-79' : '-65'} dBm</strong>
                </span>
                <span>
                  GNSS: <strong className="text-emerald-300">{vehicleState?.nearTunnel ? '±4.6m IMU' : '±1.6m CEP'}</strong>
                </span>
                <span>
                  5G V2X: <strong className="text-sky-300">{vehicleState?.nearTunnel ? '8 ms' : '4 ms'}</strong>
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDrivePlaying((p) => !p)}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white shrink-0"
                  title={drivePlaying ? 'Pause Route Drive' : 'Play Route Drive'}
                >
                  {drivePlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </button>

                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.002}
                  value={driveProgress}
                  onChange={(e) => handleScrub(parseFloat(e.target.value))}
                  className="flex-1 accent-cyan-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
                  aria-label="Scrub highway position"
                />

                <div className="flex items-center gap-1 bg-slate-900 rounded-md p-0.5 border border-white/10 shrink-0">
                  {[
                    { mult: 1, label: '1x' },
                    { mult: 25, label: '25x' },
                    { mult: 80, label: '80x' },
                  ].map((spd) => (
                    <button
                      key={spd.mult}
                      type="button"
                      onClick={() => setDriveSpeedMultiplier(spd.mult)}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono-tabular ${
                        driveSpeedMultiplier === spd.mult
                          ? 'bg-cyan-500 text-slate-950 font-semibold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {spd.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => handleScrub(0)}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white shrink-0"
                  title="Restart Corridor"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <StreetViewOverlay
              visible={streetViewOpen}
              target={streetViewTarget}
              onClose={() => setStreetViewOpen(false)}
            />
          </APIProvider>
        )}
      </div>

      <CorridorAdminPanel
        open={adminOpen}
        corridorId={selectedCorridor.id}
        onClose={() => setAdminOpen(false)}
        onNetworkUpdated={() => void loadBackendNetwork()}
      />
    </div>
  );
};
