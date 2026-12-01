import type { LatLng } from '../protocol/messages';

const R = 6_371_000; // Earth radius, metres
const toRad = (d: number) => (d * Math.PI) / 180;
const toDeg = (r: number) => (r * 180) / Math.PI;

/** Distance between two points in metres (haversine). */
export function distanceM(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Point reached by moving `meters` from `p` in direction `bearingDeg` (0 = north). */
export function offset(p: LatLng, meters: number, bearingDeg: number): LatLng {
  const d = meters / R;
  const b = toRad(bearingDeg);
  const lat1 = toRad(p.lat);
  const lng1 = toRad(p.lng);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
  const lng2 =
    lng1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return { lat: toDeg(lat2), lng: toDeg(lng2) };
}

/** Bearing from a to b in degrees (0 = north). */
export function bearing(a: LatLng, b: LatLng): number {
  const y = Math.sin(toRad(b.lng - a.lng)) * Math.cos(toRad(b.lat));
  const x =
    Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) -
    Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lng - a.lng));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** Linear interpolation between two points. Fine over the few metres a pin glides. */
export function lerp(a: LatLng, b: LatLng, t: number): LatLng {
  return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
}

export type Bounds = { ne: LatLng; sw: LatLng };

export function inBounds(p: LatLng, b: Bounds | null, padDeg = 0.002): boolean {
  if (!b) return true; // unknown bounds → treat everything as on-screen
  return (
    p.lat <= b.ne.lat + padDeg &&
    p.lat >= b.sw.lat - padDeg &&
    p.lng <= b.ne.lng + padDeg &&
    p.lng >= b.sw.lng - padDeg
  );
}

/** Polygon ring approximating a circle of `radiusM` metres, for accuracy halos. */
export function circlePolygon(center: LatLng, radiusM: number, steps = 32): [number, number][] {
  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const p = offset(center, radiusM, (i / steps) * 360);
    ring.push([p.lng, p.lat]);
  }
  return ring;
}
