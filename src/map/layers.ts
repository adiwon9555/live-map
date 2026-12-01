// Map styling as plain MapLibre style-spec JSON (paint / layout / filter).
// Everything is data-driven from feature properties, so one layer draws every friend.

export const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron'; // free, no API key
const FONT = ['Noto Sans Bold'];

const isCluster = ['has', 'point_count'];
const notCluster = ['!', ['has', 'point_count']];

export const trailLine = {
  id: 'trail-line',
  type: 'line',
  layout: { 'line-cap': 'round', 'line-join': 'round' },
  paint: {
    'line-color': ['get', 'color'],
    'line-opacity': ['get', 'opacity'],
    'line-width': 3,
  },
};

export const selectionFill = {
  id: 'selection-fill',
  type: 'fill',
  paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.15 },
};

export const selectionOutline = {
  id: 'selection-outline',
  type: 'line',
  paint: { 'line-color': ['get', 'color'], 'line-width': 1.5, 'line-opacity': 0.6 },
};

export const clusterBubble = {
  id: 'cluster-bubble',
  type: 'circle',
  filter: isCluster,
  paint: {
    'circle-color': '#1f2937',
    'circle-opacity': 0.85,
    'circle-radius': ['step', ['get', 'point_count'], 16, 10, 20, 30, 26],
    'circle-stroke-width': 2,
    'circle-stroke-color': '#ffffff',
  },
};

export const clusterCount = {
  id: 'cluster-count',
  type: 'symbol',
  filter: isCluster,
  layout: {
    'text-field': ['get', 'point_count_abbreviated'],
    'text-font': FONT,
    'text-size': 13,
    'text-allow-overlap': true,
    'text-ignore-placement': true,
  },
  paint: { 'text-color': '#ffffff' },
};

export const friendDot = {
  id: 'friend-dot',
  type: 'circle',
  filter: notCluster,
  paint: {
    'circle-radius': 13,
    'circle-color': ['get', 'color'],
    'circle-opacity': ['get', 'opacity'],
    'circle-stroke-width': 2.5,
    'circle-stroke-color': '#ffffff',
    'circle-stroke-opacity': ['get', 'opacity'],
  },
};

export const friendInitial = {
  id: 'friend-initial',
  type: 'symbol',
  filter: notCluster,
  layout: {
    'text-field': ['get', 'initial'],
    'text-font': FONT,
    'text-size': 12,
    'text-allow-overlap': true,
    'text-ignore-placement': true,
  },
  paint: { 'text-color': '#ffffff', 'text-opacity': ['get', 'opacity'] },
};

// "You are here": accuracy halo (meters → pixels at the current zoom) and a heading arrow.
export const myAccuracy = {
  id: 'my-accuracy',
  type: 'circle',
  paint: {
    'circle-color': '#1a73e8',
    'circle-opacity': 0.15,
    'circle-pitch-alignment': 'map',
    'circle-radius': [
      'interpolate',
      ['exponential', 2],
      ['zoom'],
      0,
      0,
      22,
      ['*', ['get', 'accuracy'], 100], // ~ metres→px at z22 (same approximation MapLibre's puck uses)
    ],
  },
};

export const myArrow = {
  id: 'my-arrow',
  type: 'symbol',
  layout: {
    'icon-image': 'my-arrow',
    'icon-size': 0.32,
    'icon-rotate': ['get', 'heading'],
    'icon-rotation-alignment': 'map',
    'icon-pitch-alignment': 'map',
    'icon-allow-overlap': true,
    'icon-ignore-placement': true,
  },
};
