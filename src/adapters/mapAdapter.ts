import type { FeatureCollection } from '../domain/geojson';
import type { Bounds } from '../domain/geo';

/**
 * The only thing the domain knows about the map (doc §6).
 * The MapLibre-specific code lives in src/map/, which plugs into this.
 * Swapping to Mapbox, or to a native animator, means replacing src/map/ only.
 */
export interface MapAdapter {
  setFriends(fc: FeatureCollection): void; // at most ~10 times a second
  setTrails(fc: FeatureCollection): void; // at most once a second
  setSelection(fc: FeatureCollection | null): void;
  visibleBounds(): Bounds | null;
}

/**
 * Holds the latest value for one map source and hands it to whichever leaf
 * component is mounted. Only that leaf re-renders on an update; nothing above it does.
 */
export class LayerSink<T> {
  private setter: ((v: T) => void) | null = null;
  private latest: T;

  constructor(initial: T) {
    this.latest = initial;
  }

  push(v: T): void {
    this.latest = v;
    this.setter?.(v);
  }

  get current(): T {
    return this.latest;
  }

  attach(setter: (v: T) => void): () => void {
    this.setter = setter;
    setter(this.latest);
    return () => {
      if (this.setter === setter) this.setter = null;
    };
  }
}

export const emptyFC = (): FeatureCollection => ({ type: 'FeatureCollection', features: [] });

/** A MapAdapter backed by sinks that the map's leaf components read from. */
export class SinkMapAdapter implements MapAdapter {
  readonly friends = new LayerSink<FeatureCollection>(emptyFC());
  readonly trails = new LayerSink<FeatureCollection>(emptyFC());
  readonly selection = new LayerSink<FeatureCollection>(emptyFC());
  private bounds: Bounds | null = null;
  /** Counts native map updates, for the stats overlay. */
  onUpdate: (() => void) | null = null;

  setFriends(fc: FeatureCollection): void {
    this.friends.push(fc);
    this.onUpdate?.();
  }
  setTrails(fc: FeatureCollection): void {
    this.trails.push(fc);
  }
  setSelection(fc: FeatureCollection | null): void {
    this.selection.push(fc ?? emptyFC());
  }
  visibleBounds(): Bounds | null {
    return this.bounds;
  }
  /** Called by the map component when the camera stops moving. */
  setBounds(b: Bounds | null): void {
    this.bounds = b;
  }
}
