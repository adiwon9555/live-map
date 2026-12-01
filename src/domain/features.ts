// Turns store state into the GeoJSON the map draws. Pure functions, easy to test.
import { config } from '../config';
import { circlePolygon } from './geo';
import type { Feature, FeatureCollection, Position } from './geojson';
import type { FriendState, FriendStatus } from './friendsStore';

const LOST_COLOR = '#9aa0a6';

const OPACITY: Record<FriendStatus, number> = {
  fresh: 1,
  stationary: 0.9,
  stale: 0.55,
  paused: 0.45,
  lost: 0.35,
};

export type FriendProps = {
  userId: string;
  initial: string;
  color: string;
  opacity: number;
  status: FriendStatus;
};

export function friendFeature(f: FriendState): Feature<FriendProps> {
  return {
    type: 'Feature',
    id: f.userId,
    geometry: { type: 'Point', coordinates: [f.drawn.lng, f.drawn.lat] },
    properties: {
      userId: f.userId,
      initial: f.name.charAt(0).toUpperCase(),
      color: f.status === 'lost' ? LOST_COLOR : f.color,
      opacity: OPACITY[f.status],
      status: f.status,
    },
  };
}

export type TrailProps = { userId: string; color: string; opacity: number };

const BUCKET_OPACITY = [0.85, 0.45, 0.2];

/**
 * Each friend's trail as up to three LineStrings by age (0–5, 5–10, 10–15 min),
 * so older parts look fainter. Very inaccurate points are left out.
 */
export function buildTrails(friends: Iterable<FriendState>, wallNow: number): FeatureCollection<TrailProps> {
  const features: Feature<TrailProps>[] = [];
  const edges = config.trailBucketsMs;
  for (const f of friends) {
    const pts = f.trail
      .toArray()
      .filter((p) => p.acc <= config.trailMaxAccuracyM && wallNow - p.ts <= config.trailWindowMs);
    if (pts.length < 2) continue;
    const color = f.status === 'lost' ? LOST_COLOR : f.color;
    let lo = 0;
    edges.forEach((hi, i) => {
      // points whose age is in [lo, hi). Points are oldest → newest, so adding the
      // next (newer) point joins this bucket to the one after it without a gap.
      const idx: number[] = [];
      pts.forEach((p, j) => {
        const age = wallNow - p.ts;
        if (age >= lo && age < hi) idx.push(j);
      });
      lo = hi;
      if (idx.length === 0) return;
      const start = idx[0];
      const end = Math.min(pts.length - 1, idx[idx.length - 1] + 1);
      const coords: Position[] = pts.slice(start, end + 1).map((p) => [p.lng, p.lat]);
      if (coords.length < 2) return;
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: coords },
        properties: { userId: f.userId, color, opacity: BUCKET_OPACITY[i] },
      });
    });
  }
  return { type: 'FeatureCollection', features };
}

/** Accuracy halo around the selected friend. */
export function buildSelection(f: FriendState | undefined): FeatureCollection | null {
  if (!f) return null;
  const radius = Math.max(f.latest.acc, 8);
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [circlePolygon(f.drawn, radius)] },
        properties: { color: f.color },
      },
    ],
  };
}
