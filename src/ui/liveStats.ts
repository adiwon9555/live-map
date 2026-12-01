// Numbers for the stats overlay and the friend card, published to React at most once a second.
import type { FriendsStore, FriendStatus } from '../domain/friendsStore';

export type FriendSummary = {
  userId: string;
  name: string;
  color: string;
  status: FriendStatus;
  ageSec: number;
  acc: number;
  stationarySince: number | null;
  lowBattery: boolean;
};

export type StatsSnapshot = {
  msgsPerSec: number;
  mapUpdatesPerSec: number;
  jsFps: number;
  lateFixes: number;
  counts: Record<FriendStatus, number>;
  total: number;
  friends: Map<string, FriendSummary>;
};

const emptyCounts = (): Record<FriendStatus, number> => ({ fresh: 0, stale: 0, lost: 0, stationary: 0, paused: 0 });

export class LiveStats {
  private msgs = 0;
  private mapUpdates = 0;
  private frames = 0;
  private snapshot: StatsSnapshot = {
    msgsPerSec: 0,
    mapUpdatesPerSec: 0,
    jsFps: 0,
    lateFixes: 0,
    counts: emptyCounts(),
    total: 0,
    friends: new Map(),
  };
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private raf: number | null = null;

  constructor(private readonly store: FriendsStore) {}

  countMessage = (): void => {
    this.msgs++;
  };
  countMapUpdate = (): void => {
    this.mapUpdates++;
  };

  start(): void {
    if (this.timer) return;
    let last = Date.now();
    const frame = () => {
      this.frames++;
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
    this.timer = setInterval(() => {
      const now = Date.now();
      const sec = (now - last) / 1000;
      last = now;
      this.publish(sec, now);
    }, 1000);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.raf != null) cancelAnimationFrame(this.raf);
    this.timer = null;
    this.raf = null;
  }

  private publish(sec: number, now: number): void {
    const counts = emptyCounts();
    const friends = new Map<string, FriendSummary>();
    for (const f of this.store.friends.values()) {
      counts[f.status]++;
      friends.set(f.userId, {
        userId: f.userId,
        name: f.name,
        color: f.color,
        status: f.status,
        ageSec: Math.max(0, Math.round((now - f.serverTs) / 1000)),
        acc: f.latest.acc,
        stationarySince: f.stationarySince,
        lowBattery: !!f.badges.lowBattery,
      });
    }
    this.snapshot = {
      msgsPerSec: Math.round(this.msgs / sec),
      mapUpdatesPerSec: Math.round(this.mapUpdates / sec),
      jsFps: Math.round(this.frames / sec),
      lateFixes: this.store.lateFixes,
      counts,
      total: this.store.friends.size,
      friends,
    };
    this.msgs = 0;
    this.mapUpdates = 0;
    this.frames = 0;
    for (const l of this.listeners) l();
  }

  // for useSyncExternalStore
  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  };
  getSnapshot = (): StatsSnapshot => this.snapshot;
}
