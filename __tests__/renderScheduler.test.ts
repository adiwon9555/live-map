import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { MapAdapter } from '../src/adapters/mapAdapter';
import { config } from '../src/config';
import { FriendsStore } from '../src/domain/friendsStore';
import { offset } from '../src/domain/geo';
import { RenderScheduler } from '../src/domain/renderScheduler';
import type { Fix } from '../src/protocol/messages';

/** Manual timers so the test controls time. */
function fakeTimers() {
  let id = 0;
  const pending = new Map<number, { fn: () => void; at: number; every?: number }>();
  let now = 0;
  return {
    get now() {
      return now;
    },
    timers: {
      setTimeout: (fn: () => void, ms: number) => (pending.set(++id, { fn, at: now + ms }), id),
      clearTimeout: (h: unknown) => void pending.delete(h as number),
      setInterval: (fn: () => void, ms: number) => (pending.set(++id, { fn, at: now + ms, every: ms }), id),
      clearInterval: (h: unknown) => void pending.delete(h as number),
    },
    /** Advance time, running due timers in order. */
    advance(ms: number) {
      const end = now + ms;
      for (;;) {
        let next: [number, { fn: () => void; at: number; every?: number }] | undefined;
        for (const e of pending) if (e[1].at <= end && (!next || e[1].at < next[1].at)) next = e;
        if (!next) break;
        const [key, t] = next;
        now = t.at;
        if (t.every) t.at += t.every;
        else pending.delete(key);
        t.fn();
      }
      now = end;
    },
  };
}

function setup() {
  const ft = fakeTimers();
  const wallBase = 1_000_000;
  const clock = { now: () => ft.now, wallNow: () => wallBase + ft.now };
  const store = new FriendsStore(clock);
  const calls = { friends: 0, trails: 0 };
  const map: MapAdapter = {
    setFriends: () => void calls.friends++,
    setTrails: () => void calls.trails++,
    setSelection: () => {},
    visibleBounds: () => null,
  };
  const scheduler = new RenderScheduler(store, map, clock, config, ft.timers);
  const fix = (id: number, metres: number): Fix => {
    const p = offset(config.venue, metres, id * 10);
    return { lat: p.lat, lng: p.lng, acc: 10, ts: clock.wallNow(), motion: 'foot' };
  };
  return { ft, store, scheduler, calls, fix, wall: clock.wallNow };
}

describe('RenderScheduler', () => {
  it('turns many messages in one tick into one map update', () => {
    const s = setup();
    s.scheduler.start();
    s.ft.advance(0);
    s.calls.friends = 0;

    for (let i = 0; i < 10; i++) {
      s.store.apply({ type: 'delta', userId: `u${i}`, fix: s.fix(i, 0), serverTs: s.wall(), cursor: String(i) });
    }
    s.ft.advance(0); // the tick that was scheduled by the first message
    assert.equal(s.calls.friends, 1);
  });

  it('updates at most every 100 ms while gliding, then goes idle', () => {
    const s = setup();
    s.store.apply({ type: 'delta', userId: 'a', fix: s.fix(1, 0), serverTs: s.wall(), cursor: '1' });
    s.scheduler.start();
    s.ft.advance(5000);
    s.calls.friends = 0;

    s.store.apply({ type: 'delta', userId: 'a', fix: s.fix(1, 10), serverTs: s.wall(), cursor: '2' });
    s.ft.advance(1000); // 1 s glide
    assert.ok(s.calls.friends >= 10 && s.calls.friends <= 12, `expected ~11 updates, got ${s.calls.friends}`);

    const before = s.calls.friends;
    s.ft.advance(3000); // nobody moving
    assert.equal(s.calls.friends, before, 'no map updates while nothing moves');
    assert.equal(s.scheduler.isIdle, true);
  });

  it('in per-message mode, redraws once per message', () => {
    const s = setup();
    s.scheduler.start();
    s.scheduler.setMode('perMessage');
    s.ft.advance(0);
    s.calls.friends = 0;
    for (let i = 0; i < 10; i++) {
      s.store.apply({ type: 'delta', userId: `u${i}`, fix: s.fix(i, 0), serverTs: s.wall(), cursor: String(i) });
    }
    assert.equal(s.calls.friends, 10);
  });

  it('updates trails at most once a second', () => {
    const s = setup();
    s.scheduler.start();
    s.ft.advance(0);
    s.calls.trails = 0;
    for (let i = 0; i < 20; i++) {
      s.store.apply({ type: 'delta', userId: 'a', fix: s.fix(1, i * 5), serverTs: s.wall(), cursor: String(i) });
      s.ft.advance(100);
    }
    // 2 s of messages → about 2 trail updates
    assert.ok(s.calls.trails <= 3, `expected ≤ 3 trail updates, got ${s.calls.trails}`);
  });
});
