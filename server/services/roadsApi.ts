import type { PolylinePoint, RoadSegment } from '../../src/types/tollEngine.ts';
import { haversineMeters, projectPointOntoPolyline } from '../engine/geo.ts';

export interface SnapToRoadsResponse {
  mode: 'GOOGLE_ROADS_API' | 'INTERNAL_NETWORK_FALLBACK';
  snappedPoints: Array<{
    location: PolylinePoint;
    originalIndex?: number;
    placeId?: string;
    matchedSegmentId: string | null;
    isTollable: boolean;
  }>;
  warnings: string[];
}

/**
 * Optional Google Roads API Snap-to-Roads server-side helper.
 * Respects GMP limits (max 100 points per request, spacing advisory <= 300m)
 * and NEVER uses snapped places alone as toll authority—all points are re-validated
 * against our authoritative RoadSegment database.
 */
export async function snapTraceWithValidation(
  points: PolylinePoint[],
  segments: RoadSegment[]
): Promise<SnapToRoadsResponse> {
  const warnings: string[] = [];
  if (points.length === 0) {
    return { mode: 'INTERNAL_NETWORK_FALLBACK', snappedPoints: [], warnings: [] };
  }

  // Validate 300m spacing guideline
  for (let i = 1; i < points.length; i++) {
    const gapM = haversineMeters(points[i - 1], points[i]);
    if (gapM > 300) {
      warnings.push(
        `Point ${i - 1}->${i} spacing (${gapM.toFixed(0)}m) exceeds Google Roads 300m guideline`
      );
    }
  }

  const bounded = points.slice(0, 100);
  if (points.length > 100) {
    warnings.push(`Truncated batch from ${points.length} to 100 points (Roads API max limit)`);
  }

  const apiKey = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
  if (apiKey && !process.env.DISABLE_EXTERNAL_ROADS_API) {
    try {
      const pathParam = bounded.map((p) => `${p.lat},${p.lng}`).join('|');
      const url = `https://roads.googleapis.com/v1/snapToRoads?path=${encodeURIComponent(pathParam)}&interpolate=false&key=${encodeURIComponent(apiKey)}`;
      const resp = await fetch(url);
      if (resp.ok) {
        const data = (await resp.json()) as {
          snappedPoints?: Array<{
            location: { latitude: number; longitude: number };
            originalIndex?: number;
            placeId?: string;
          }>;
        };
        const snapped = (data.snappedPoints ?? []).map((sp) => {
          const pt = { lat: sp.location.latitude, lng: sp.location.longitude };
          const internalMatch = findClosestInternalSegment(pt, segments);
          return {
            location: pt,
            originalIndex: sp.originalIndex,
            placeId: sp.placeId,
            matchedSegmentId: internalMatch?.segment_id ?? null,
            isTollable: internalMatch?.is_tollable ?? false,
          };
        });
        return { mode: 'GOOGLE_ROADS_API', snappedPoints: snapped, warnings };
      }
      warnings.push(`Google Roads API returned HTTP ${resp.status}; using internal topology snapper`);
    } catch (err) {
      warnings.push(`Roads API unavailable (${err instanceof Error ? err.message : String(err)}); using internal topology snapper`);
    }
  }

  const fallback = bounded.map((pt, idx) => {
    const seg = findClosestInternalSegment(pt, segments);
    const proj = seg ? projectPointOntoPolyline(pt, seg.polyline) : null;
    return {
      location: proj ? proj.projectedPoint : pt,
      originalIndex: idx,
      matchedSegmentId: seg?.segment_id ?? null,
      isTollable: seg?.is_tollable ?? false,
    };
  });

  return {
    mode: 'INTERNAL_NETWORK_FALLBACK',
    snappedPoints: fallback,
    warnings,
  };
}

function findClosestInternalSegment(pt: PolylinePoint, segments: RoadSegment[]): RoadSegment | null {
  let best: RoadSegment | null = null;
  let bestDist = 45;
  for (const seg of segments) {
    if (seg.data_validation_status === 'DISABLED') continue;
    const proj = projectPointOntoPolyline(pt, seg.polyline);
    if (proj.distanceMeters < bestDist) {
      bestDist = proj.distanceMeters;
      best = seg;
    }
  }
  return best;
}
