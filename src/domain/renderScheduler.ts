import { config as defaultConfig } from '../config';
import type { MapAdapter } from '../adapters/mapAdapter';
import { buildSelection, buildTrails, friendFeature } from './features';
import type { FeatureCollection } from './geojson';
import { inBounds } from './geo';
import type { FriendsStore, StoreClock } from './friendsStore';

/**
 * scheduled  – the design: messages only update the store; the map is redrawn
 *              on a ≤10 Hz tick, only while something moves (doc §10).
 * perMessage – for comparison: redraw the map on every message, no gliding.
 */
export type RenderMode = 'scheduled' | 'perMessage';

type Timers = {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (h: unknown) => void;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (h: unknown) => void;
};

const defaultTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
};

type SchedulerConfig = Pick<typeof defaultConfig, 'friendsTickMs' | 'trailsTickMs' | 'freshnessTickMs'>;

export class RenderScheduler {
  mode: RenderMode = 'scheduled';
  private running = false;
  private timer: unknown = null;
  private freshTimer: unknown = null;
  private lastTrails = -Infinity;
  private unsubscribe: (() => void) | null = null;
  private selectedId: string | null = null;

  constructor(
    private readonly store: FriendsStore,
    private readonly map: MapAdapter,
    private readonly clock: StoreClock,
    private readonly cfg: SchedulerConfig = defaultConfig,
    private readonly timers: Timers = defaultTimers,
  ) {}

  /** Call when the map screen is focused and the app is active. */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.unsubscribe = this.store.onApplied(() => this.onMessage());
    this.freshTimer = this.timers.setInterval(() => {
      // ages change even when nobody moves: refresh freshness, and let trails fade
      if (this.store.refreshFreshness()) this.wake();
      this.store.trailsDirty = true;
      this.wake();
    }, this.cfg.freshnessTickMs);
    this.lastTrails = -Infinity;
    this.wake();
  }

  /** Call when the map screen loses focus or the app goes to the background. */
  stop(): void {
    this.running = false;
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (this.timer != null) this.timers.clearTimeout(this.timer);
    if (this.freshTimer != null) this.timers.clearInterval(this.freshTimer);
    this.timer = null;
    this.freshTimer = null;
  }

  setMode(mode: RenderMode): void {
    this.mode = mode;
    this.wake();
  }

  select(userId: string | null): void {
    this.selectedId = userId;
    this.map.setSelection(buildSelection(userId ? this.store.friends.get(userId) : undefined));
  }

  get isIdle(): boolean {
    return this.timer == null;
  }

  private onMessage(): void {
    if (!this.running) return;
    if (this.mode === 'perMessage') {
      // naive approach: one map update per message, pins jump (no glide)
      for (const f of this.store.friends.values()) this.store.snap(f);
      this.pushFriends(this.clock.now());
      this.store.dirty.clear();
      this.wake(); // still lets trails update on their own 1 Hz timer
      return;
    }
    this.wake();
  }

  /** Make sure a tick is scheduled. Cheap to call many times. */
  wake(): void {
    if (!this.running || this.timer != null) return;
    this.timer = this.timers.setTimeout(this.tick, 0);
  }

  /** One frame of work. Public for tests. */
  tick = (): void => {
    this.timer = null;
    if (!this.running) return;
    const now = this.clock.now();

    if (this.mode === 'scheduled' && (this.store.isAnimating() || this.store.dirty.size > 0)) {
      this.pushFriends(now);
      this.store.dirty.clear();
    }

    if (this.store.trailsDirty && now - this.lastTrails >= this.cfg.trailsTickMs) {
      this.map.setTrails(buildTrails(this.store.friends.values(), this.clock.wallNow()));
      this.store.trailsDirty = false;
      this.lastTrails = now;
    }

    // keep ticking only while there's work; otherwise sleep until the next message
    if (this.mode === 'scheduled' && this.store.isAnimating()) {
      this.timer = this.timers.setTimeout(this.tick, this.cfg.friendsTickMs);
    } else if (this.store.trailsDirty) {
      const wait = Math.max(0, this.lastTrails + this.cfg.trailsTickMs - now);
      this.timer = this.timers.setTimeout(this.tick, wait);
    }
  };

  private pushFriends(now: number): void {
    const bounds = this.map.visibleBounds();
    const fc: FeatureCollection = { type: 'FeatureCollection', features: [] };
    for (const f of this.store.friends.values()) {
      // only on-screen pins glide; off-screen ones jump straight to their target
      if (!inBounds(f.target, bounds) && !inBounds(f.drawn, bounds)) this.store.snap(f);
      else this.store.positionAt(f, now);
      fc.features.push(friendFeature(f));
    }
    this.map.setFriends(fc);
    if (this.selectedId) {
      const sel = this.store.friends.get(this.selectedId);
      if (!sel) this.selectedId = null;
      this.map.setSelection(buildSelection(sel));
    }
  }
}
