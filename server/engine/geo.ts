import type { PolylinePoint } from '../../src/types/tollEngine.ts';

const EARTH_RADIUS_KM = 6371.0088;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function toRad(deg: number): number {
  return deg * DEG_TO_RAD;
}

export function toDeg(rad: number): number {
  return rad * RAD_TO_DEG;
}

export function haversineKm(a: PolylinePoint, b: PolylinePoint): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function haversineMeters(a: PolylinePoint, b: PolylinePoint): number {
  return haversineKm(a, b) * 1000;
}

export function polylineLengthKm(polyline: PolylinePoint[]): number {
  let total = 0;
  for (let i = 1; i < polyline.length; i++) {
    total += haversineKm(polyline[i - 1], polyline[i]);
  }
  return total;
}

export function computeBearingDeg(from: PolylinePoint, to: PolylinePoint): number {
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const dLng = toRad(to.lng - from.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return ((toDeg(Math.atan2(y, x)) % 360) + 360) % 360;
}

export function smallestAngleDiffDeg(a: number, b: number): number {
  const diff = ((((a - b) % 360) + 540) % 360) - 180;
  return Math.abs(diff);
}

/**
 * Projects an angle difference respecting unidirectional vs bidirectional travel.
 */
export function headingDiffForDirection(
  vehicleHeadingDeg: number,
  segmentBearingDeg: number,
  direction: 'FORWARD' | 'REVERSE' | 'BIDIRECTIONAL'
): number {
  if (direction === 'FORWARD') {
    return smallestAngleDiffDeg(vehicleHeadingDeg, segmentBearingDeg);
  }
  if (direction === 'REVERSE') {
    return smallestAngleDiffDeg(vehicleHeadingDeg, (segmentBearingDeg + 180) % 360);
  }
  return Math.min(
    smallestAngleDiffDeg(vehicleHeadingDeg, segmentBearingDeg),
    smallestAngleDiffDeg(vehicleHeadingDeg, (segmentBearingDeg + 180) % 360)
  );
}

export interface PolylineProjection {
  distanceMeters: number;
  projectedPoint: PolylinePoint;
  alongKm: number;
  totalKm: number;
  fraction: number;
  localBearingDeg: number;
  edgeIndex: number;
}

/**
 * Local tangent-plane projection of a GNSS point onto a polyline.
 * Accurate within sub-meter tolerances over highway segment spans.
 */
export function projectPointOntoPolyline(
  point: PolylinePoint,
  polyline: PolylinePoint[]
): PolylineProjection {
  if (polyline.length === 0) {
    return {
      distanceMeters: Number.POSITIVE_INFINITY,
      projectedPoint: point,
      alongKm: 0,
      totalKm: 0,
      fraction: 0,
      localBearingDeg: 0,
      edgeIndex: 0,
    };
  }
  if (polyline.length === 1) {
    return {
      distanceMeters: haversineMeters(point, polyline[0]),
      projectedPoint: polyline[0],
      alongKm: 0,
      totalKm: 0,
      fraction: 0,
      localBearingDeg: 0,
      edgeIndex: 0,
    };
  }

  const refLatRad = toRad(point.lat);
  const metersPerDegLat = 111132.92;
  const metersPerDegLng = 111412.84 * Math.cos(refLatRad);

  const toXY = (p: PolylinePoint) => ({
    x: (p.lng - point.lng) * metersPerDegLng,
    y: (p.lat - point.lat) * metersPerDegLat,
  });

  let bestDistSq = Number.POSITIVE_INFINITY;
  let bestProjected: PolylinePoint = polyline[0];
  let bestAlongKm = 0;
  let bestBearing = 0;
  let bestEdgeIndex = 0;

  let cumulativeKm = 0;

  for (let i = 0; i < polyline.length - 1; i++) {
    const a = polyline[i];
    const b = polyline[i + 1];
    const edgeKm = haversineKm(a, b);
    const axy = toXY(a);
    const bxy = toXY(b);
    const dx = bxy.x - axy.x;
    const dy = bxy.y - axy.y;
    const lenSq = dx * dx + dy * dy;

    let t = 0;
    if (lenSq > 1e-9) {
      // point is at origin (0, 0) in local XY
      t = Math.max(0, Math.min(1, (-axy.x * dx + -axy.y * dy) / lenSq));
    }

    const px = axy.x + t * dx;
    const py = axy.y + t * dy;
    const distSq = px * px + py * py;

    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestProjected = {
        lat: a.lat + t * (b.lat - a.lat),
        lng: a.lng + t * (b.lng - a.lng),
      };
      bestAlongKm = cumulativeKm + t * edgeKm;
      bestBearing = computeBearingDeg(a, b);
      bestEdgeIndex = i;
    }

    cumulativeKm += edgeKm;
  }

  return {
    distanceMeters: Math.sqrt(bestDistSq),
    projectedPoint: bestProjected,
    alongKm: bestAlongKm,
    totalKm: cumulativeKm,
    fraction: cumulativeKm > 0 ? bestAlongKm / cumulativeKm : 0,
    localBearingDeg: bestBearing,
    edgeIndex: bestEdgeIndex,
  };
}

/**
 * Generates a laterally offset parallel polyline (e.g. +16m right / west/east service road).
 */
export function offsetPolylineMeters(
  polyline: PolylinePoint[],
  rightOffsetMeters: number
): PolylinePoint[] {
  if (polyline.length < 2) return polyline;
  return polyline.map((pt, idx) => {
    const prev = polyline[Math.max(0, idx - 1)];
    const next = polyline[Math.min(polyline.length - 1, idx + 1)];
    const bearingRad = toRad(computeBearingDeg(prev, next));
    // Right perpendicular of bearing (clockwise 90 deg)
    const perpBearingRad = bearingRad + Math.PI / 2;
    const metersPerDegLat = 111132.92;
    const metersPerDegLng = 111412.84 * Math.cos(toRad(pt.lat));
    const northM = Math.cos(perpBearingRad) * rightOffsetMeters;
    const eastM = Math.sin(perpBearingRad) * rightOffsetMeters;
    return {
      lat: Number((pt.lat + northM / metersPerDegLat).toFixed(6)),
      lng: Number((pt.lng + eastM / metersPerDegLng).toFixed(6)),
    };
  });
}

/**
 * Interpolates a coordinate along a polyline by normalized fraction [0..1].
 */
export function samplePolylineAtFraction(
  polyline: PolylinePoint[],
  fraction: number
): { point: PolylinePoint; headingDeg: number; totalKm: number } {
  if (polyline.length === 0) {
    return { point: { lat: 0, lng: 0 }, headingDeg: 0, totalKm: 0 };
  }
  if (polyline.length === 1) {
    return { point: polyline[0], headingDeg: 0, totalKm: 0 };
  }
  const f = Math.max(0, Math.min(1, fraction));
  const segLengths: number[] = [];
  let totalKm = 0;
  for (let i = 1; i < polyline.length; i++) {
    const d = haversineKm(polyline[i - 1], polyline[i]);
    segLengths.push(d);
    totalKm += d;
  }
  const targetKm = f * totalKm;
  let acc = 0;
  for (let i = 0; i < segLengths.length; i++) {
    const len = segLengths[i];
    if (acc + len >= targetKm || i === segLengths.length - 1) {
      const localT = len > 0 ? (targetKm - acc) / len : 0;
      const a = polyline[i];
      const b = polyline[i + 1];
      return {
        point: {
          lat: a.lat + localT * (b.lat - a.lat),
          lng: a.lng + localT * (b.lng - a.lng),
        },
        headingDeg: computeBearingDeg(a, b),
        totalKm,
      };
    }
    acc += len;
  }
  return {
    point: polyline[polyline.length - 1],
    headingDeg: computeBearingDeg(polyline[polyline.length - 2], polyline[polyline.length - 1]),
    totalKm,
  };
}

/**
 * Advances a point along a given compass bearing by `distanceMeters`.
 */
export function movePointMeters(
  origin: PolylinePoint,
  bearingDeg: number,
  distanceMeters: number
): PolylinePoint {
  const rad = toRad(bearingDeg);
  const metersPerDegLat = 111132.92;
  const metersPerDegLng = 111412.84 * Math.cos(toRad(origin.lat));
  const northM = Math.cos(rad) * distanceMeters;
  const eastM = Math.sin(rad) * distanceMeters;
  return {
    lat: Number((origin.lat + northM / metersPerDegLat).toFixed(6)),
    lng: Number((origin.lng + eastM / metersPerDegLng).toFixed(6)),
  };
}

/**
 * Builds a connected chain of intermediate waypoints between anchors spaced at most `stepKm`.
 */
export function densifyPolyline(points: PolylinePoint[], maxStepKm = 0.5): PolylinePoint[] {
  if (points.length < 2) return points;
  const out: PolylinePoint[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const dist = haversineKm(a, b);
    const steps = Math.max(1, Math.ceil(dist / maxStepKm));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      out.push({
        lat: Number((a.lat + t * (b.lat - a.lat)).toFixed(6)),
        lng: Number((a.lng + t * (b.lng - a.lng)).toFixed(6)),
      });
    }
  }
  return out;
}
