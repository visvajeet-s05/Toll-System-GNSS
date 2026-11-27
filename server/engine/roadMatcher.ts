import type {
  CandidateMatchScore,
  RoadMatchResult,
  RoadSegment,
  TelemetryInput,
  TollSegmentSession,
} from '../../src/types/tollEngine.ts';
import {
  headingDiffForDirection,
  projectPointOntoPolyline,
} from './geo.ts';

const MAX_RELIABLE_ACCURACY_M = 40;
const MIN_RELIABLE_SATELLITES = 4;
const AMBIGUITY_SCORE_DELTA = 4.5;

export interface MatchContext {
  segments: RoadSegment[];
  previousSegment: RoadSegment | null;
  session: TollSegmentSession | null;
}

function isSegmentConnected(prev: RoadSegment, next: RoadSegment): boolean {
  if (prev.segment_id === next.segment_id) return true;
  if (prev.connected_segment_ids.includes(next.segment_id)) return true;
  if (next.connected_segment_ids.includes(prev.segment_id)) return true;
  return (
    prev.end_node_id === next.start_node_id ||
    prev.start_node_id === next.end_node_id ||
    prev.end_node_id === next.end_node_id ||
    prev.start_node_id === next.start_node_id
  );
}

/**
 * Computes multi-factor sequential road-matching scores for all valid segments in corridor.
 * Enforces road topology, heading alignment, speed plausibility, vertical layer separation,
 * and temporal hysteresis to eliminate parallel service-road false positives.
 */
export function matchTelemetryToRoadNetwork(
  input: TelemetryInput,
  ctx: MatchContext
): RoadMatchResult {
  const point = { lat: input.lat, lng: input.lng };
  const satCount = input.gnss_satellites ?? 12;

  const activeSegments = ctx.segments.filter((seg) => {
    if (seg.data_validation_status === 'DISABLED') return false;
    if (seg.effective_to && Date.parse(seg.effective_to) < input.timestamp_ms) return false;
    return true;
  });

  if (activeSegments.length === 0) {
    return {
      status: 'NO_MATCH',
      matched_segment: null,
      classification: 'UNKNOWN',
      is_tollable: false,
      confidence: 0,
      perpendicular_distance_m: Number.POSITIVE_INFINITY,
      along_segment_km: 0,
      chainage_km: 0,
      projected_point: point,
      reason: 'No verified road segments configured for corridor',
      candidates: [],
    };
  }

  const prevSeg = ctx.previousSegment;
  const yawRateAbs = Math.abs(input.imu_yaw_rate_dps ?? 0);
  const candidates: Array<{
    score: CandidateMatchScore;
    segment: RoadSegment;
    proj: ReturnType<typeof projectPointOntoPolyline>;
  }> = [];

  for (const seg of activeSegments) {
    const proj = projectPointOntoPolyline(point, seg.polyline);
    const effectiveHalfWidth = Math.max(4, seg.road_width_m / 2);
    const searchWindow = Math.max(45, effectiveHalfWidth + Math.min(35, input.accuracy_m * 1.4));
    if (proj.distanceMeters > searchWindow) {
      continue;
    }

    // 1. Position proximity score (0..35)
    const offsetBeyondEdge = Math.max(0, proj.distanceMeters - effectiveHalfWidth * 0.6);
    const scaleM = Math.max(9, Math.min(22, input.accuracy_m * 0.8 + 8));
    const positionScore = 35 * Math.exp(-(offsetBeyondEdge * offsetBeyondEdge) / (2 * scaleM * scaleM));

    // 2. Heading alignment score (0..26, negative if wrong-way on unidirectional road)
    const headingDiff = headingDiffForDirection(
      input.heading_deg,
      proj.localBearingDeg,
      seg.direction_of_travel
    );
    let headingScore = 26 * Math.exp(-(headingDiff * headingDiff) / (2 * 24 * 24));
    if (headingDiff > 70) {
      headingScore -= 24;
    } else if (headingDiff > 38) {
      headingScore -= 10;
    }

    // 3. Speed plausibility score (0..12)
    let speedScore = 10;
    if (input.speed_kmh > seg.max_speed_kmh + 15) {
      speedScore = -8;
    } else if (input.speed_kmh < seg.min_speed_kmh && input.speed_kmh > 3) {
      // Moving slowly on expressway is plausible in traffic, though slightly less characteristic than service road
      speedScore = seg.is_tollable ? 4 : 9;
    } else if (seg.is_tollable && input.speed_kmh >= 55) {
      speedScore = 12;
    } else if (!seg.is_tollable && seg.road_classification === 'SERVICE_ROAD' && input.speed_kmh <= 55) {
      speedScore = 11;
    }

    // 4. Topological connectivity & vertical layer continuity (-35..+18)
    let connectivityScore = 0;
    let layerPenalty = 0;
    const prevAtEndNode = prevSeg && prevSeg.segment_id === seg.segment_id && proj.fraction >= 0.996;
    if (prevSeg) {
      if (prevSeg.segment_id === seg.segment_id) {
        connectivityScore = prevAtEndNode && proj.distanceMeters > 10 ? 8 : 18;
      } else if (isSegmentConnected(prevSeg, seg)) {
        connectivityScore = 16;
      } else {
        // Non-connected segment jump!
        connectivityScore = -14;
        if (prevSeg.layer_level !== seg.layer_level) {
          // Overpass/underpass crossing without ramp connectivity MUST stay isolated
          layerPenalty = 35;
        }
      }
    } else {
      connectivityScore = 6;
    }

    // 5. Temporal continuity & lateral drift hysteresis (-10..+18)
    let temporalScore = 0;
    if (prevSeg) {
      if (prevSeg.segment_id === seg.segment_id) {
        temporalScore = prevAtEndNode && proj.distanceMeters > 12 ? 0 : 10;
        // Parallel service-road GPS drift protection:
        // If already confirmed on TOLLABLE_HIGHWAY, moving smoothly (low yaw rate), heading aligned with highway,
        // and still within mainline trajectory (not past end node), stay biased toward TOLLABLE_HIGHWAY.
        if (
          prevSeg.is_tollable &&
          !prevAtEndNode &&
          headingDiff <= 14 &&
          yawRateAbs < 4.5 &&
          input.speed_kmh >= 40 &&
          proj.distanceMeters <= 22
        ) {
          temporalScore += 8;
        }
      } else if (prevSeg.road_classification === seg.road_classification && isSegmentConnected(prevSeg, seg)) {
        temporalScore = 10;
      } else if (isSegmentConnected(prevSeg, seg)) {
        if (seg.road_classification === 'EXIT_RAMP' || seg.road_classification === 'ENTRY_RAMP') {
          temporalScore = headingDiff <= 30 && proj.distanceMeters <= 8 ? 14 : 4;
        } else {
          temporalScore = 6;
        }
      } else {
        temporalScore = -10;
      }
    }

    // 6. Sensor & GNSS consistency (-15..+8)
    let sensorScore = 8;
    if (input.accuracy_m > 30) {
      sensorScore -= Math.min(18, (input.accuracy_m - 25) * 0.5);
    }
    if (satCount < 6) {
      sensorScore -= (6 - satCount) * 3;
    }
    if (yawRateAbs > 12 && (seg.road_classification === 'EXIT_RAMP' || seg.road_classification === 'ENTRY_RAMP')) {
      sensorScore += 5;
    }

    const totalScore =
      positionScore +
      headingScore +
      speedScore +
      connectivityScore +
      temporalScore +
      sensorScore -
      layerPenalty;

    candidates.push({
      segment: seg,
      proj,
      score: {
        segment_id: seg.segment_id,
        segment_name: seg.name,
        road_classification: seg.road_classification,
        is_tollable: seg.is_tollable,
        position_score: Number(positionScore.toFixed(2)),
        heading_score: Number(headingScore.toFixed(2)),
        speed_score: Number(speedScore.toFixed(2)),
        connectivity_score: Number(connectivityScore.toFixed(2)),
        temporal_continuity_score: Number(temporalScore.toFixed(2)),
        sensor_consistency_score: Number(sensorScore.toFixed(2)),
        layer_penalty: layerPenalty,
        total_score: Number(totalScore.toFixed(2)),
        perpendicular_distance_m: Number(proj.distanceMeters.toFixed(2)),
        heading_diff_deg: Number(headingDiff.toFixed(2)),
        layer_level: seg.layer_level,
      },
    });
  }

  candidates.sort((a, b) => b.score.total_score - a.score.total_score);

  if (candidates.length === 0) {
    return {
      status: 'NO_MATCH',
      matched_segment: null,
      classification: 'UNKNOWN',
      is_tollable: false,
      confidence: 0,
      perpendicular_distance_m: Number.POSITIVE_INFINITY,
      along_segment_km: 0,
      chainage_km: ctx.session?.current_chainage_km ?? 0,
      projected_point: point,
      reason: 'Vehicle outside mapped road corridor',
      candidates: [],
    };
  }

  const best = candidates[0];
  const second = candidates[1];

  const chainageSpan = best.segment.end_chainage_km - best.segment.start_chainage_km;
  const computedChainage =
    best.segment.start_chainage_km + best.proj.fraction * Math.max(0, chainageSpan);

  // Explicit GNSS uncertainty gate
  if (input.accuracy_m > MAX_RELIABLE_ACCURACY_M || satCount < MIN_RELIABLE_SATELLITES) {
    return {
      status: 'UNCERTAIN',
      matched_segment: best.segment,
      classification: best.segment.road_classification,
      is_tollable: best.segment.is_tollable,
      confidence: Math.max(0.15, Math.min(0.55, best.score.total_score / 110)),
      perpendicular_distance_m: best.score.perpendicular_distance_m,
      along_segment_km: Number(best.proj.alongKm.toFixed(4)),
      chainage_km: Number(computedChainage.toFixed(4)),
      projected_point: best.proj.projectedPoint,
      reason: `GNSS uncertainty too high (accuracy=${input.accuracy_m.toFixed(1)}m, sats=${satCount})`,
      candidates: candidates.slice(0, 4).map((c) => c.score),
    };
  }

  // Score threshold & ambiguity guard
  if (best.score.total_score < 36) {
    return {
      status: 'NO_MATCH',
      matched_segment: null,
      classification: 'UNKNOWN',
      is_tollable: false,
      confidence: Math.max(0, Math.min(0.45, best.score.total_score / 100)),
      perpendicular_distance_m: best.score.perpendicular_distance_m,
      along_segment_km: 0,
      chainage_km: ctx.session?.current_chainage_km ?? 0,
      projected_point: point,
      reason: `No reliable candidate match (top score=${best.score.total_score.toFixed(1)})`,
      candidates: candidates.slice(0, 4).map((c) => c.score),
    };
  }

  if (
    second &&
    second.segment.is_tollable !== best.segment.is_tollable &&
    best.score.total_score - second.score.total_score < AMBIGUITY_SCORE_DELTA &&
    input.accuracy_m > 16
  ) {
    return {
      status: 'UNCERTAIN',
      matched_segment: best.segment,
      classification: best.segment.road_classification,
      is_tollable: best.segment.is_tollable,
      confidence: 0.52,
      perpendicular_distance_m: best.score.perpendicular_distance_m,
      along_segment_km: Number(best.proj.alongKm.toFixed(4)),
      chainage_km: Number(computedChainage.toFixed(4)),
      projected_point: best.proj.projectedPoint,
      reason: `Ambiguous between ${best.segment.road_classification} and ${second.segment.road_classification}`,
      candidates: candidates.slice(0, 4).map((c) => c.score),
    };
  }

  const normalizedConfidence = Number(
    Math.max(0.55, Math.min(0.995, (best.score.total_score + 10) / 110)).toFixed(3)
  );

  return {
    status: 'CONFIRMED',
    matched_segment: best.segment,
    classification: best.segment.road_classification,
    is_tollable: best.segment.is_tollable,
    confidence: normalizedConfidence,
    perpendicular_distance_m: best.score.perpendicular_distance_m,
    along_segment_km: Number(best.proj.alongKm.toFixed(4)),
    chainage_km: Number(computedChainage.toFixed(4)),
    projected_point: best.proj.projectedPoint,
    reason: `Matched ${best.segment.road_classification} (score=${best.score.total_score.toFixed(1)}, perp=${best.score.perpendicular_distance_m}m, hdgDiff=${best.score.heading_diff_deg}°)`,
    candidates: candidates.slice(0, 4).map((c) => c.score),
  };
}
