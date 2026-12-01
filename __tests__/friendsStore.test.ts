import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { config } from '../src/config';
import { FriendsStore } from '../src/domain/friendsStore';
import { offset } from '../src/domain/geo';
import type { Fix } from '../src/protocol/messages';

const venue = config.venue;

function setup() {
  let now = 1000; // animation clock
  let wall = 1_000_000; // wall clock
  const store = new FriendsStore({ now: () => now, wallNow: () => wall });
  return {
    store,
    advance(ms: number) {
      now += ms;
      wall += ms;
    },
    get wall() {
      return wall;
    },
  };
}

const fixAt = (metresNorth: number, ts: number, acc = 10): Fix => {
  const p = offset(venue, metresNorth, 0);
  return { lat: p.lat, lng: p.lng, acc, ts, motion: 'foot' };
};

describe('FriendsStore.apply', () => {
  it('places a friend on first sighting without animating', () => {
    const t = setup();
    t.store.apply({ type: 'delta', userId: 'a', fix: fixAt(0, t.wall), serverTs: t.wall, cursor: '1' });
    const f = t.store.friends.get('a')!;
    assert.equal(f.animMs, 0);
    assert.equal(t.store.isAnimating(), false);
  });

  it('glides to a new fix over min(gap, 1 s)', () => {
    const t = setup();
    t.store.apply({ type: 'delta', userId: 'a', fix: fixAt(0, t.wall), serverTs: t.wall, cursor: '1' });
    t.advance(7000);
    t.store.apply({ type: 'delta', userId: 'a', fix: fixAt(10, t.wall), serverTs: t.wall, cursor: '2' });
    const f = t.store.friends.get('a')!;
    assert.equal(f.animMs, 1000);
    assert.equal(t.store.isAnimating(), true);

    t.advance(500);
    const mid = t.store.positionAt(f, 1000 + 7000 + 500);
    const midNorth = offset(venue, 5, 0).lat;
    assert.ok(Math.abs(mid.lat - midNorth) < 1e-6, 'halfway through the glide, the pin is halfway there');

    t.store.positionAt(f, 1000 + 7000 + 1000);
    assert.equal(t.store.isAnimating(), false);
  });

  it('snaps instead of gliding after a big jump', () => {
    const t = setup();
    t.store.apply({ type: 'delta', userId: 'a', fix: fixAt(0, t.wall), serverTs: t.wall, cursor: '1' });
    t.advance(5000);
    t.store.apply({ type: 'delta', userId: 'a', fix: fixAt(900, t.wall), serverTs: t.wall, cursor: '2' });
    assert.equal(t.store.friends.get('a')!.animMs, 0);
  });

  it('snaps after a long silence', () => {
    const t = setup();
    t.store.apply({ type: 'delta', userId: 'a', fix: fixAt(0, t.wall), serverTs: t.wall, cursor: '1' });
    t.advance(120_000);
    t.store.apply({ type: 'delta', userId: 'a', fix: fixAt(20, t.wall), serverTs: t.wall, cursor: '2' });
    assert.equal(t.store.friends.get('a')!.animMs, 0);
  });

  it('puts a late fix into the trail without moving the pin back', () => {
    const t = setup();
    const t0 = t.wall;
    t.store.apply({ type: 'delta', userId: 'a', fix: fixAt(0, t0), serverTs: t0, cursor: '1' });
    t.advance(10_000);
    t.store.apply({ type: 'delta', userId: 'a', fix: fixAt(20, t0 + 10_000), serverTs: t.wall, cursor: '2' });
    const f = t.store.friends.get('a')!;
    const targetBefore = f.target;

    t.store.apply({ type: 'delta', userId: 'a', fix: fixAt(10, t0 + 5000), serverTs: t.wall, cursor: '3' });

    assert.deepEqual(f.target, targetBefore);
    assert.deepEqual(f.trail.toArray().map((p) => p.ts), [t0, t0 + 5000, t0 + 10_000]);
    assert.equal(t.store.lateFixes, 1);
  });

  it('moves through fresh → stale → lost as time passes', () => {
    const t = setup();
    t.store.apply({ type: 'delta', userId: 'a', fix: fixAt(0, t.wall), serverTs: t.wall, cursor: '1' });
    const f = t.store.friends.get('a')!;
    assert.equal(f.status, 'fresh');
    t.advance(config.freshMs + 1);
    assert.equal(t.store.refreshFreshness(), true);
    assert.equal(f.status, 'stale');
    t.advance(config.lostMs);
    t.store.refreshFreshness();
    assert.equal(f.status, 'lost');
  });

  it('shows a stationary friend as stationary, not lost', () => {
    const t = setup();
    t.store.apply({ type: 'delta', userId: 'a', fix: fixAt(0, t.wall), serverTs: t.wall, cursor: '1' });
    t.store.apply({ type: 'status', userId: 'a', status: 'stationary', serverTs: t.wall });
    t.advance(config.lostMs * 3);
    t.store.refreshFreshness();
    assert.equal(t.store.friends.get('a')!.status, 'stationary');
  });

  it('removes a friend who left', () => {
    const t = setup();
    t.store.apply({ type: 'delta', userId: 'a', fix: fixAt(0, t.wall), serverTs: t.wall, cursor: '1' });
    t.store.apply({ type: 'status', userId: 'a', status: 'left', serverTs: t.wall });
    assert.equal(t.store.friends.has('a'), false);
  });
});
