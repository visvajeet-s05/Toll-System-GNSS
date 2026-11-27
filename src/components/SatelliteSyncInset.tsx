import React, { useEffect, useRef } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  Map as GoogleMapView,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Satellite, X } from 'lucide-react';
import { buildRouteVertices, setCorridorRouteVertices } from '../data/corridorRoutes';
import { HighwayCorridor, LatLngLiteral } from '../types/tolling';
import { SatelliteTileMap } from './SatelliteTileMap';
import { VehicleMarkerSvg } from './VehicleMarkerSvg';

interface SatelliteSyncInsetProps {
  corridor: HighwayCorridor;
  vehiclePosition: LatLngLiteral;
  headingDeg: number;
  speedKmh: number;
  inTunnel: boolean;
  onClose: () => void;
}

const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

interface PolylineHandle {
  setOptions: (opts: {
    strokeColor?: string;
    strokeOpacity?: number;
    strokeWeight?: number;
    zIndex?: number;
  }) => void;
  setMap: (map: unknown | null) => void;
}

interface CameraHandle {
  moveCamera: (opts: {
    center?: LatLngLiteral;
    zoom?: number;
    heading?: number;
    tilt?: number;
  }) => void;
}

const InnerSatelliteTracker: React.FC<{
  corridor: HighwayCorridor;
  vehiclePosition: LatLngLiteral;
  headingDeg: number;
  inTunnel: boolean;
}> = ({ corridor, vehiclePosition, headingDeg, inTunnel }) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<PolylineHandle[]>([]);

  useEffect(() => {
    if (!routesLib || !map) return;

    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];
    let cancelled = false;

    const routeClass = routesLib.Route as unknown as {
      computeRoutes: (req: unknown) => Promise<{
        routes: Array<{
          path?: Array<{ lat: number | (() => number); lng: number | (() => number) }>;
          createPolylines?: () => PolylineHandle[];
        }>;
      }>;
    };

    routeClass
      .computeRoutes({
        origin: corridor.origin,
        destination: corridor.destination,
        travelMode: 'DRIVING',
        routingPreference: 'TRAFFIC_AWARE',
        polylineQuality: 'HIGH_QUALITY',
        fields: ['path'],
      })
      .then(({ routes }) => {
        if (cancelled || !routes?.[0]) return;
        const primary = routes[0];
        if (primary.path) {
          setCorridorRouteVertices(corridor.id, buildRouteVertices(primary.path));
        }
        if (primary.createPolylines) {
          const casing = primary.createPolylines();
          casing.forEach((l) => {
            l.setOptions({ strokeColor: '#020617', strokeOpacity: 0.72, strokeWeight: 8, zIndex: 1 });
            l.setMap(map);
          });
          const lines = primary.createPolylines();
          lines.forEach((l) => {
            l.setOptions({ strokeColor: '#22d3ee', strokeOpacity: 0.92, strokeWeight: 4.5, zIndex: 2 });
            l.setMap(map);
          });
          polylinesRef.current = [...casing, ...lines];
        }
      })
      .catch(() => {
        // Silently ignore transient inset route error; main map handles full reporting
      });

    return () => {
      cancelled = true;
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, [routesLib, map, corridor]);

  useEffect(() => {
    if (!map) return;
    const camMap = map as unknown as CameraHandle;
    camMap.moveCamera({
      center: vehiclePosition,
      heading: headingDeg,
      tilt: 54,
      zoom: 17.6,
    });
  }, [map, vehiclePosition, headingDeg]);

  return (
    <AdvancedMarker position={vehiclePosition} title="Simulated vehicle position on Google satellite imagery">
      <div style={{ transform: `rotate(${headingDeg}deg)` }}>
        <VehicleMarkerSvg size="sm" inTunnel={inTunnel} isHero={true} />
      </div>
    </AdvancedMarker>
  );
};

export const SatelliteSyncInset: React.FC<SatelliteSyncInsetProps> = ({
  corridor,
  vehiclePosition,
  headingDeg,
  speedKmh,
  inTunnel,
  onClose,
}) => {
  return (
    <div className="pointer-events-auto absolute top-3 right-4 md:right-5 z-10 w-[300px] sm:w-[330px] rounded-xl border border-cyan-500/40 bg-[#0B0F17]/95 shadow-2xl overflow-hidden">
      <div className="px-3 py-2 border-b border-white/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Satellite className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-white truncate">
              {GOOGLE_MAPS_API_KEY ? 'Google Satellite' : 'Live Satellite View'} · {corridor.code}
            </p>
            <p className="font-mono-tabular text-[10px] text-slate-400 truncate">
              {inTunnel ? 'Simulated tunnel IMU' : 'Road-snapped GNSS'} · {speedKmh} km/h · HDG{' '}
              {Math.round(headingDeg)}°
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 shrink-0"
          title="Hide Satellite Inset"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="w-full h-[185px] bg-slate-950 relative">
        {GOOGLE_MAPS_API_KEY ? (
          <APIProvider apiKey={GOOGLE_MAPS_API_KEY} language="en" region="IN">
            <GoogleMapView
              style={{ width: '100%', height: '100%' }}
              defaultCenter={vehiclePosition}
              defaultZoom={17.6}
              mapId="DEMO_MAP_ID"
              mapTypeId="satellite"
              disableDefaultUI={true}
              gestureHandling="none"
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            >
              <InnerSatelliteTracker
                corridor={corridor}
                vehiclePosition={vehiclePosition}
                headingDeg={headingDeg}
                inTunnel={inTunnel}
              />
            </GoogleMapView>
          </APIProvider>
        ) : (
          <SatelliteTileMap
            center={vehiclePosition}
            zoom={17}
            baseStyle="hybrid"
            interactive={false}
            showZoomControls={false}
            rotationDeg={-headingDeg}
          >
            {(proj) => {
              const pt = proj.latLngToPx(vehiclePosition.lat, vehiclePosition.lng);
              return (
                <g transform={`translate(${pt.x}, ${pt.y})`}>
                  <circle
                    r={16}
                    fill="rgba(34,211,238,0.18)"
                    stroke="#22d3ee"
                    strokeWidth={1.2}
                    strokeDasharray="3 3"
                  />
                  <foreignObject x={-14} y={-14} width={28} height={28}>
                    <div
                      style={{
                        width: '28px',
                        height: '28px',
                        transform: `rotate(${headingDeg}deg)`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <VehicleMarkerSvg size="sm" inTunnel={inTunnel} isHero={true} />
                    </div>
                  </foreignObject>
                </g>
              );
            }}
          </SatelliteTileMap>
        )}
      </div>
      <div className="px-3 py-1.5 border-t border-white/10 text-[9px] text-slate-400">
        {GOOGLE_MAPS_API_KEY
          ? 'Google satellite basemap · road-snapped simulated vehicle telemetry'
          : 'Esri Satellite + Road Hybrid · heading-aligned corridor sync'}
      </div>
    </div>
  );
};
