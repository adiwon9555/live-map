import { config } from '../config';
import { bearing, distanceM, offset } from '../domain/geo';
import type { ConnectionState, SocketClient, Unsubscribe } from '../adapters/socketClient';
import { decode, encode } from '../protocol/codec';
import type { Fix, FriendSnapshot, LatLng, ServerMessage } from '../protocol/messages';
import { NAMES, PALETTE } from './names';

type SimMode = 'walking' | 'still' | 'silent';

type SimFriend = {
  id: string;
  name: string;
  color: string;
  pos: LatLng;
  heading: number;
  speed: number; // m/s
  mode: SimMode;
  until: number; // when the current still/silent period ends
  nextSendAt: number;
  lastTs: number; // ts of the newest fix we sent
  recent: Fix[]; // last few fixes, used to fake late (out-of-order) fixes
  history: Fix[]; // last 15 min, what the "server" would keep for snapshots
  lowBattery: boolean;
};

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const chance = (p: number) => Math.random() < p;

/**
 * Pretends to be the WebSocket gateway. Implements the same SocketClient interface
 * as a real client would, and every message goes through the codec as JSON text,
 * so swapping in a real socket changes nothing else in the app.
 *
 * Behaviour per friend: walks around the center point and reports every 3–10 s;
 * sometimes stops (stationary), goes silent (→ stale → lost), or sends a late fix.
 */
export class SimulatedSocket implements SocketClient {
  private friends: SimFriend[] = [];
  private msgListeners = new Set<(m: ServerMessage) => void>();
  private stateListeners = new Set<(s: ConnectionState) => void>();
  private loop: ReturnType<typeof setInterval> | null = null;
  private cursor = 0;
  private paused = false;
  private subscribed = false;

  /** `center` is where the fake crowd gathers: the user's own location, or the venue as a fallback. */
  constructor(
    private friendCount = 25,
    private center: LatLng = config.venue,
  ) {}

  // ── SocketClient ──────────────────────────────────────────────

  subscribe(_sessionId: string): void {
    if (this.subscribed) return;
    this.subscribed = true;
    this.emitState('reconnecting');
    if (this.friends.length === 0) this.addFriends(this.friendCount, false);
    setTimeout(() => {
      if (!this.subscribed) return;
      this.emitState('connected');
      this.send({ type: 'snapshot', friends: this.friends.map((f) => this.snapshotOf(f)), cursor: this.nextCursor() });
      this.loop = setInterval(this.step, 250);
    }, 300);
  }

  unsubscribe(_sessionId: string): void {
    this.subscribed = false;
    if (this.loop) clearInterval(this.loop);
    this.loop = null;
    this.emitState('offline');
  }

  onMessage(cb: (m: ServerMessage) => void): Unsubscribe {
    this.msgListeners.add(cb);
    return () => this.msgListeners.delete(cb);
  }

  onStateChange(cb: (s: ConnectionState) => void): Unsubscribe {
    this.stateListeners.add(cb);
    return () => this.stateListeners.delete(cb);
  }

  // ── Demo controls ─────────────────────────────────────────────

  setPaused(p: boolean): void {
    this.paused = p;
    if (!p) {
      const now = Date.now();
      for (const f of this.friends) f.nextSendAt = Math.min(f.nextSendAt, now + rand(0, 2000));
    }
  }

  setFriendCount(n: number): void {
    this.friendCount = n;
    if (n > this.friends.length) {
      this.addFriends(n - this.friends.length, true);
    } else {
      const removed = this.friends.splice(n);
      for (const f of removed) this.send({ type: 'status', userId: f.id, status: 'left', serverTs: Date.now() });
    }
  }

  /**
   * Like a reconnect backlog: for each moving friend, a run of positions between their
   * last report and now, all delivered at once. ~`total` messages in one go.
   */
  burst(total = 200): void {
    const movers = this.friends.filter((f) => f.mode === 'walking');
    if (movers.length === 0) return;
    const per = Math.max(1, Math.ceil(total / movers.length));
    const now = Date.now();
    for (const f of movers) {
      const span = Math.max(per * 50, now - f.lastTs);
      const start = now - span;
      for (let i = 1; i <= per; i++) {
        const ts = Math.max(f.lastTs + 1, Math.round(start + (span * i) / per));
        this.walk(f, (span / per) / 1000);
        this.sendFix(f, ts, now);
      }
      f.nextSendAt = now + rand(config.sim.sendEveryMinMs, config.sim.sendEveryMaxMs);
    }
  }

  // ── Simulation ────────────────────────────────────────────────

  private step = (): void => {
    if (this.paused) return;
    const now = Date.now();
    for (const f of this.friends) {
      if (f.mode === 'silent') {
        if (now < f.until) continue;
        // back online somewhere else: a big jump, so the pin snaps instead of gliding
        f.mode = 'walking';
        f.pos = this.randomPoint(0.8);
        f.nextSendAt = now;
      }
      if (f.mode === 'still') {
        if (now < f.until) continue;
        f.mode = 'walking';
        f.nextSendAt = now;
      }
      if (now < f.nextSendAt) continue;

      const dt = (now - f.lastTs) / 1000;
      this.walk(f, dt);
      this.sendFix(f, now, now);

      if (chance(config.sim.chanceLateFix)) this.sendLateFix(f, now);

      if (chance(config.sim.chanceStop)) {
        f.mode = 'still';
        f.until = now + rand(20_000, 90_000);
        this.send({ type: 'status', userId: f.id, status: 'stationary', serverTs: now });
      } else if (chance(config.sim.chanceGoSilent)) {
        f.mode = 'silent';
        f.until = now + rand(config.sim.silentMinMs, config.sim.silentMaxMs);
      }
      f.nextSendAt = now + rand(config.sim.sendEveryMinMs, config.sim.sendEveryMaxMs);
    }
  };

  /** Move a friend forward by `dtSec` of walking, staying near the center. */
  private walk(f: SimFriend, dtSec: number): void {
    const dist = Math.min(f.speed * config.sim.speedUp * dtSec, 120);
    f.heading = (f.heading + rand(-35, 35) + 360) % 360;
    if (distanceM(f.pos, this.center) > config.venueRadiusM) {
      f.heading = (bearing(f.pos, this.center) + rand(-30, 30) + 360) % 360;
    }
    f.pos = offset(f.pos, dist, f.heading);
  }

  private makeFix(f: SimFriend, ts: number): Fix {
    // occasionally a poor indoor reading, which the trail leaves out
    const acc = chance(0.06) ? rand(60, 90) : rand(4, 18);
    return { lat: f.pos.lat, lng: f.pos.lng, acc: Math.round(acc), ts, heading: Math.round(f.heading), motion: 'foot' };
  }

  private sendFix(f: SimFriend, ts: number, serverTs: number): void {
    const fix = this.makeFix(f, ts);
    f.lastTs = ts;
    f.recent.push(fix);
    if (f.recent.length > 4) f.recent.shift();
    this.remember(f, fix);
    this.send({
      type: 'delta',
      userId: f.id,
      fix,
      serverTs,
      badges: f.lowBattery ? { lowBattery: true } : undefined,
      cursor: this.nextCursor(),
    });
  }

  /** A point between the last two fixes, with an older timestamp (as if from a backlog). */
  private sendLateFix(f: SimFriend, now: number): void {
    const [a, b] = f.recent.slice(-3, -1);
    if (!a || !b) return;
    const fix: Fix = {
      lat: (a.lat + b.lat) / 2,
      lng: (a.lng + b.lng) / 2,
      acc: 10,
      ts: Math.round((a.ts + b.ts) / 2),
      motion: 'foot',
    };
    this.send({ type: 'delta', userId: f.id, fix, serverTs: now, cursor: this.nextCursor() });
    f.history.push(fix);
    f.history.sort((x, y) => x.ts - y.ts);
  }

  private addFriends(n: number, announce: boolean): void {
    const start = this.friends.length;
    const added: SimFriend[] = [];
    for (let i = 0; i < n; i++) {
      const idx = start + i;
      const f = this.createFriend(idx);
      this.friends.push(f);
      added.push(f);
    }
    if (announce && this.subscribed) {
      this.send({ type: 'snapshot', friends: added.map((f) => this.snapshotOf(f)), cursor: this.nextCursor() });
    }
  }

  private createFriend(idx: number): SimFriend {
    const now = Date.now();
    const f: SimFriend = {
      id: `u${idx + 1}`,
      name: NAMES[idx % NAMES.length],
      color: PALETTE[idx % PALETTE.length],
      pos: this.randomPoint(0.7),
      heading: rand(0, 360),
      speed: config.sim.walkSpeedMps * rand(0.7, 1.3),
      mode: 'walking',
      until: 0,
      nextSendAt: now + rand(0, config.sim.sendEveryMaxMs),
      lastTs: now - config.sim.historyMs,
      recent: [],
      history: [],
      lowBattery: idx % 9 === 4,
    };
    return f;
  }

  /** Latest position + last 15 minutes. Pre-generates a trail the first time, so the map isn't empty at launch. */
  private snapshotOf(f: SimFriend): FriendSnapshot {
    const now = Date.now();
    if (f.history.length === 0) {
      for (let ts = now - config.sim.historyMs; ts < now; ts += rand(5000, 9000)) {
        this.walk(f, 7);
        this.remember(f, this.makeFix(f, Math.round(ts)));
      }
      f.lastTs = f.history.length ? f.history[f.history.length - 1].ts : now;
      f.recent = f.history.slice(-4);
    }
    const latest = f.history[f.history.length - 1] ?? this.makeFix(f, now);
    return { userId: f.id, name: f.name, color: f.color, latest, trail: [...f.history], serverTs: now };
  }

  private remember(f: SimFriend, fix: Fix): void {
    f.history.push(fix);
    const cutoff = Date.now() - config.trailWindowMs;
    while (f.history.length > config.trailCapacity || (f.history.length && f.history[0].ts < cutoff)) {
      f.history.shift();
    }
  }

  private randomPoint(scale: number): LatLng {
    return offset(this.center, Math.sqrt(Math.random()) * config.venueRadiusM * scale, rand(0, 360));
  }

  private nextCursor(): string {
    this.cursor += 1;
    return String(this.cursor);
  }

  /** Every message goes over the "wire" as JSON and back through the codec. */
  private send(msg: ServerMessage): void {
    const decoded = decode(encode(msg));
    if (!decoded) return;
    for (const l of this.msgListeners) l(decoded);
  }

  private emitState(s: ConnectionState): void {
    for (const l of this.stateListeners) l(s);
  }
}
