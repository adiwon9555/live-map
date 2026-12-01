// Minimal GeoJSON types (structurally compatible with @types/geojson), so the
// domain doesn't depend on the map library's type packages.

export type Position = [number, number];

export type Geometry =
  | { type: 'Point'; coordinates: Position }
  | { type: 'LineString'; coordinates: Position[] }
  | { type: 'Polygon'; coordinates: Position[][] };

export type Feature<P = Record<string, unknown>> = {
  type: 'Feature';
  id?: string | number;
  geometry: Geometry;
  properties: P;
};

export type FeatureCollection<P = Record<string, unknown>> = {
  type: 'FeatureCollection';
  features: Feature<P>[];
};
