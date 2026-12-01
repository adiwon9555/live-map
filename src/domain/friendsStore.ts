import { config as defaultConfig } from '../config';
import type { Badges, Fix, FriendSnapshot, LatLng, ServerMessage } from '../protocol/messages';
import { distanceM, lerp } from './geo';
import { RingBuffer } from './ringBuffer';

export type FriendStatus = 'fresh' | 'stale' | 'lost' | 'stationary' | 'paused';

export type FriendState = {
  userId: string;
  name: string;
  color: string;
  latest: Fix; // newest real position
  serverTs: number; // server receive time, drives freshness
  drawn: LatLng; // where the pin is on screen right now
  from: LatLng; // the pin glides from here…
  target: LatLng; // …to here
  animStart: number;
  animMs: number;
  trail: RingBuffer<Fix>;
  reported: 'moving' | 'stationary' | 'paused';
  stationarySince: number | null;
  status: FriendStatus;
  badges: Badges;
};

export type StoreClock = {
  /** monotonic clock for animation (performance.now) */
  now: () => number;
  /** wall clock for freshness (Date.now; in production this is server time) */
  wallNow: () => number;
};

type StoreConfig = Pick<
  typeof defaultConfig,
  'trailCapacity' | 'maxGlideMs' | 'snapDistanceM' | 'snapGapMs' | 'freshMs' | 'lostMs'
>;

const defaultClock: StoreClock = {
  now: () => (globalThis.performance ? globalThis.performance.now() : Date.now()),
  wallNow: () => Date.now(),
};

const toLatLng = (f: Fix): LatLng => ({ lat: f.lat, lng: f.lng });
const fallbackColor = '#7a7a7a';

/**
 * Holds friends' live state outside React (doc §10).
 * apply() is cheap and runs for every message; drawing is the scheduler's job.
 */
export class FriendsStore {
  readonly friends = new Map<string, FriendState>();
  /** friends whose pin needs redrawing on the next tick */
  readonly dirty = new Set<string>();
  trailsDirty = false;
  /** stats */
  lateFixes = 0;

  private animating = new Set<string>();
  private listeners = new Set<(m: ServerMessage) => void>();

  constructor(
    private readonly clock: StoreClock = defaultClock,
    private readonly cfg: StoreConfig = defaultConfig,
  ) {}

  /** Notified after every applied message (the scheduler wakes up from this). */
  onApplied(cb: (m: ServerMessage) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  apply(msg: ServerMessage): void {
    switch (msg.type) {
      case 'snapshot':
        for (const s of msg.friends) this.applySnapshot(s);
        break;
      case 'delta':
        this.applyDelta(msg.userId, msg.fix, msg.serverTs, msg.badges);
        break;
      case 'status':
        this.applyStatus(msg.userId, msg.status, msg.serverTs);
        break;
      case 'end':
        this.clear();
        break;
    }
    for (const l of this.listeners) l(msg);
  }

  private applySnapshot(s: FriendSnapshot): void {
    let f = this.friends.get(s.userId);
    if (!f) {
      f = this.create(s.userId, s.name, s.color, s.latest, s.serverTs);
    } else {
      f.name = s.name;
      f.color = s.color;
    }
    f.trail.clear();
    for (const p of [...s.trail].sort((a, b) => a.ts - b.ts)) f.trail.push(p);
    if (s.latest.ts > f.latest.ts) this.moveTo(f, s.latest, s.serverTs);
    this.trailsDirty = true;
    this.dirty.add(f.userId);
  }

  private applyDelta(userId: string, fix: Fix, serverTs: number, badges?: Badges): void {
    const f = this.friends.get(userId);
    if (!f) {
      // first sighting without a snapshot: place it, no animation
      const created = this.create(userId, userId, fallbackColor, fix, serverTs);
      created.trail.push(fix);
      if (badges) created.badges = badges;
      this.trailsDirty = true;
      return;
    }
    if (badges) f.badges = badges;

    if (fix.ts <= f.latest.ts) {
      // late fix from an offline backlog: fill in the trail, never move the pin backwards
      f.trail.insertSorted(fix, (p) => p.ts);
      this.lateFixes++;
      this.trailsDirty = true;
      return;
    }

    f.trail.push(fix);
    this.trailsDirty = true;
    if (f.reported === 'stationary' || f.reported === 'paused') {
      f.reported = 'moving';
      f.stationarySince = null;
    }
    this.moveTo(f, fix, serverTs);
  }

  private applyStatus(userId: string, status: 'stationary' | 'paused' | 'left', serverTs: number): void {
    if (status === 'left') {
      this.friends.delete(userId);
      this.animating.delete(userId);
      this.dirty.add(userId); // forces a redraw without them
      this.trailsDirty = true;
      return;
    }
    const f = this.friends.get(userId);
    if (!f) return;
    f.reported = status;
    f.serverTs = Math.max(f.serverTs, serverTs);
    f.stationarySince = status === 'stationary' ? (f.stationarySince ?? f.latest.ts) : null;
    this.updateStatus(f, this.clock.wallNow());
    this.dirty.add(userId);
  }

  private create(userId: string, name: string, color: string, fix: Fix, serverTs: number): FriendState {
    const p = toLatLng(fix);
    const f: FriendState = {
      userId,
      name,
      color,
      latest: fix,
      serverTs,
      drawn: p,
      from: p,
      target: p,
      animStart: this.clock.now(),
      animMs: 0,
      trail: new RingBuffer<Fix>(this.cfg.trailCapacity),
      reported: fix.motion === 'still' ? 'stationary' : 'moving',
      stationarySince: fix.motion === 'still' ? fix.ts : null,
      status: 'fresh',
      badges: {},
    };
    this.friends.set(userId, f);
    this.updateStatus(f, this.clock.wallNow());
    this.dirty.add(userId);
    return f;
  }

  /** Start a glide from where the pin is drawn now to the new fix (or snap). */
  private moveTo(f: FriendState, fix: Fix, serverTs: number): void {
    const now = this.clock.now();
    this.positionAt(f, now); // freeze the current drawn position as the start
    const gap = fix.ts - f.latest.ts;
    const target = toLatLng(fix);
    f.latest = fix;
    f.serverTs = serverTs;
    f.from = f.drawn;
    f.target = target;
    f.animStart = now;
    f.animMs =
      distanceM(f.drawn, target) > this.cfg.snapDistanceM || gap > this.cfg.snapGapMs
        ? 0
        : Math.min(gap, this.cfg.maxGlideMs);
    if (f.animMs === 0) f.drawn = target;
    else this.animating.add(f.userId);
    this.updateStatus(f, this.clock.wallNow());
    this.dirty.add(f.userId);
  }

  /** Where the pin should be at `now`. Updates f.drawn. */
  positionAt(f: FriendState, now: number): LatLng {
    if (f.animMs <= 0) {
      f.drawn = f.target;
      this.animating.delete(f.userId);
      return f.drawn;
    }
    const t = Math.min(1, Math.max(0, (now - f.animStart) / f.animMs));
    f.drawn = lerp(f.from, f.target, t);
    if (t >= 1) this.animating.delete(f.userId);
    return f.drawn;
  }

  /** Jump straight to the target (used for off-screen pins). */
  snap(f: FriendState): void {
    f.drawn = f.target;
    f.animMs = 0;
    this.animating.delete(f.userId);
  }

  isAnimating(): boolean {
    return this.animating.size > 0;
  }

  /** Recompute fresh / stale / lost. Returns true if any pin's look changed. */
  refreshFreshness(): boolean {
    const wall = this.clock.wallNow();
    let changed = false;
    for (const f of this.friends.values()) {
      if (this.updateStatus(f, wall)) {
        this.dirty.add(f.userId);
        changed = true;
      }
    }
    return changed;
  }

  private updateStatus(f: FriendState, wall: number): boolean {
    const before = f.status;
    const age = wall - f.serverTs;
    if (f.reported === 'paused') f.status = 'paused';
    else if (f.reported === 'stationary') f.status = 'stationary';
    else if (age < this.cfg.freshMs) f.status = 'fresh';
    else if (age < this.cfg.lostMs) f.status = 'stale';
    else f.status = 'lost';
    return before !== f.status;
  }

  clear(): void {
    this.friends.clear();
    this.animating.clear();
    this.dirty.clear();
    this.trailsDirty = true;
  }
}
