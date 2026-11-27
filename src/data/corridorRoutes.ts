import { INDIAN_HIGHWAY_CORRIDORS } from './corridors';
import { HighwayCorridor, LatLngLiteral } from '../types/tolling';

export interface RouteVertex {
  lat: number;
  lng: number;
  cumKm: number;
  bearingDeg: number;
  curvatureDegPerKm: number;
}

export interface SampledRoadPose {
  position: LatLngLiteral;
  headingDeg: number;
  curvatureNorm: number; // -1 (left bend) to +1 (right bend)
  elapsedKm: number;
  totalKm: number;
  progress: number;
  nearTunnel: boolean;
  altitudeM: number;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function haversineKm(a: LatLngLiteral, b: LatLngLiteral): number {
  const R = 6371;
  const dLat = (b.lat - a.lat) * DEG_TO_RAD;
  const dLng = (b.lng - a.lng) * DEG_TO_RAD;
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function computeBearingDeg(a: LatLngLiteral, b: LatLngLiteral): number {
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const dLng = (b.lng - a.lng) * DEG_TO_RAD;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return ((Math.atan2(y, x) * RAD_TO_DEG) + 360) % 360;
}

/**
 * Shortest-arc angular interpolation (handles 359° -> 1° wrap smoothly).
 */
export function lerpAngleDeg(a: number, b: number, t: number): number {
  const delta = (((b - a) % 360) + 540) % 360 - 180;
  return (a + delta * t + 360) % 360;
}

export function angleDeltaDeg(fromDeg: number, toDeg: number): number {
  return (((toDeg - fromDeg) % 360) + 540) % 360 - 180;
}

/**
 * Build dense road vertices with cumulative km, smooth vertex bearings, and local road curvature.
 */
export function buildRouteVertices(
  rawPath: Array<{ lat: number | (() => number); lng: number | (() => number) }>
): RouteVertex[] {
  if (!rawPath || rawPath.length === 0) return [];
  const rawPts: LatLngLiteral[] = rawPath.map((p) => ({
    lat: typeof p.lat === 'function' ? p.lat() : p.lat,
    lng: typeof p.lng === 'function' ? p.lng() : p.lng,
  }));

  // Deduplicate identical consecutive coordinates to prevent zero-length bearing spikes
  const pts: LatLngLiteral[] = [];
  for (const pt of rawPts) {
    const prev = pts[pts.length - 1];
    if (!prev || Math.abs(prev.lat - pt.lat) > 1e-6 || Math.abs(prev.lng - pt.lng) > 1e-6) {
      pts.push(pt);
    }
  }
  if (pts.length === 0) return [];

  const cumKms: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    cumKms.push(cumKms[i - 1] + haversineKm(pts[i - 1], pts[i]));
  }

  // Smooth bearing by looking slightly ahead/behind along the road
  const bearings: number[] = pts.map((_, i) => {
    if (pts.length === 1) return 0;
    const prevIdx = Math.max(0, i - 1);
    const nextIdx = Math.min(pts.length - 1, i + 1);
    return computeBearingDeg(pts[prevIdx], pts[nextIdx]);
  });

  return pts.map((pt, i) => {
    const prevIdx = Math.max(0, i - 2);
    const nextIdx = Math.min(pts.length - 1, i + 2);
    const spanKm = Math.max(0.05, cumKms[nextIdx] - cumKms[prevIdx]);
    const dHeading = angleDeltaDeg(bearings[prevIdx], bearings[nextIdx]);
    return {
      lat: pt.lat,
      lng: pt.lng,
      cumKm: cumKms[i],
      bearingDeg: bearings[i],
      curvatureDegPerKm: dHeading / spanKm,
    };
  });
}

/**
 * Generates a Catmull-Rom subdivided smooth highway spine from corridor checkpoints
 * when live Google Routes vertices haven't loaded yet (or offline).
 */
function buildFallbackCorridorVertices(corridor: HighwayCorridor): RouteVertex[] {
  const controlPts: LatLngLiteral[] = [
    corridor.origin,
    ...corridor.checkpoints
      .filter((c) => c.kind !== 'entry' && c.kind !== 'exit')
      .map((c) => c.position),
    corridor.destination,
  ];
  if (controlPts.length < 2) return [];

  const dense: LatLngLiteral[] = [];
  const subSteps = 24;
  for (let i = 0; i < controlPts.length - 1; i++) {
    const p0 = controlPts[Math.max(0, i - 1)];
    const p1 = controlPts[i];
    const p2 = controlPts[i + 1];
    const p3 = controlPts[Math.min(controlPts.length - 1, i + 2)];

    for (let s = 0; s < subSteps; s++) {
      const t = s / subSteps;
      const t2 = t * t;
      const t3 = t2 * t;
      const lat =
        0.5 *
        (2 * p1.lat +
          (-p0.lat + p2.lat) * t +
          (2 * p0.lat - 5 * p1.lat + 4 * p2.lat - p3.lat) * t2 +
          (-p0.lat + 3 * p1.lat - 3 * p2.lat + p3.lat) * t3);
      const lng =
        0.5 *
        (2 * p1.lng +
          (-p0.lng + p2.lng) * t +
          (2 * p0.lng - 5 * p1.lng + 4 * p2.lng - p3.lng) * t2 +
          (-p0.lng + 3 * p1.lng - 3 * p2.lng + p3.lng) * t3);
      dense.push({ lat, lng });
    }
  }
  dense.push(controlPts[controlPts.length - 1]);
  return buildRouteVertices(dense);
}

// Shared cache so GoogleMapsCorridorAnalyzer, SatelliteSyncInset, and PureGnssScene
// all operate on the exact same real Google Maps road polyline once computed.
const liveRouteCache: Record<string, RouteVertex[]> = {};
const fallbackRouteCache: Record<string, RouteVertex[]> = {};

for (const c of INDIAN_HIGHWAY_CORRIDORS) {
  fallbackRouteCache[c.id] = buildFallbackCorridorVertices(c);
}

export function setCorridorRouteVertices(corridorId: string, vertices: RouteVertex[]): void {
  if (vertices.length >= 2) {
    liveRouteCache[corridorId] = vertices;
  }
}

export function getCorridorRouteVertices(corridor: HighwayCorridor): RouteVertex[] {
  return liveRouteCache[corridor.id] ?? fallbackRouteCache[corridor.id] ?? buildFallbackCorridorVertices(corridor);
}

/**
 * Sample smoothed vehicle pose (position, interpolated bearing, road curvature) at a distance or fraction.
 */
export function sampleVerticesAtFraction(
  vertices: RouteVertex[],
  fraction: number,
  corridor?: HighwayCorridor
): SampledRoadPose | null {
  if (vertices.length === 0) return null;
  const tunnelPos = corridor?.checkpoints.find((c) => c.kind === 'tunnel')?.position;

  if (vertices.length === 1) {
    return {
      position: { lat: vertices[0].lat, lng: vertices[0].lng },
      headingDeg: vertices[0].bearingDeg,
      curvatureNorm: 0,
      elapsedKm: 0,
      totalKm: corridor?.lengthKm ?? 1,
      progress: 0,
      nearTunnel: false,
      altitudeM: corridor?.id.includes('mumbai') ? 480 : 265,
    };
  }

  const clamped = Math.max(0, Math.min(1, fraction));
  const totalKm = vertices[vertices.length - 1].cumKm || corridor?.lengthKm || 1;
  const targetKm = clamped * totalKm;

  let lo = 0;
  let hi = vertices.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (vertices[mid].cumKm <= targetKm) lo = mid;
    else hi = mid;
  }

  const v0 = vertices[lo];
  const v1 = vertices[hi];
  const segLen = Math.max(1e-6, v1.cumKm - v0.cumKm);
  const t = Math.max(0, Math.min(1, (targetKm - v0.cumKm) / segLen));

  const position: LatLngLiteral = {
    lat: v0.lat + (v1.lat - v0.lat) * t,
    lng: v0.lng + (v1.lng - v0.lng) * t,
  };
  const headingDeg = lerpAngleDeg(v0.bearingDeg, v1.bearingDeg, t);
  const curv = v0.curvatureDegPerKm + (v1.curvatureDegPerKm - v0.curvatureDegPerKm) * t;
  const curvatureNorm = Math.max(-1, Math.min(1, curv / 18));
  const nearTunnel = tunnelPos ? haversineKm(position, tunnelPos) < 2.2 : false;

  const baseAlt = corridor?.id.includes('mumbai') ? 480 : 265;
  const altitudeM = Math.round(baseAlt + Math.sin(clamped * Math.PI * 4) * 42);

  return {
    position,
    headingDeg,
    curvatureNorm,
    elapsedKm: targetKm,
    totalKm,
    progress: clamped,
    nearTunnel,
    altitudeM,
  };
}

export function sampleCorridorByDistanceKm(
  corridor: HighwayCorridor,
  distanceKm: number
): SampledRoadPose {
  const vertices = getCorridorRouteVertices(corridor);
  const totalKm = vertices[vertices.length - 1]?.cumKm || corridor.lengthKm || 1;
  const frac = ((distanceKm % totalKm) + totalKm) % totalKm / totalKm;
  return (
    sampleVerticesAtFraction(vertices, frac, corridor) ?? {
      position: corridor.origin,
      headingDeg: 180,
      curvatureNorm: 0,
      elapsedKm: 0,
      totalKm,
      progress: 0,
      nearTunnel: false,
      altitudeM: 265,
    }
  );
}
