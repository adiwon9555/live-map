// Composition root: wires the modules together. The only file that knows every concrete class.
import type { LatLng } from '../protocol/messages';
import { SinkMapAdapter } from '../adapters/mapAdapter';
import { FriendsStore, type StoreClock } from '../domain/friendsStore';
import { RenderScheduler } from '../domain/renderScheduler';
import { SimulatedSocket } from '../sim/simulatedSocket';
import { LiveStats } from '../ui/liveStats';

export const SESSION_ID = 'coldplay-crew';

export function createLiveMap(initialFriends = 25, center?: LatLng) {
  const clock: StoreClock = {
    now: () => performance.now(),
    wallNow: () => Date.now(),
  };
  const store = new FriendsStore(clock);
  const map = new SinkMapAdapter();
  const scheduler = new RenderScheduler(store, map, clock);
  // Swap this line for a real WebSocket client; nothing else changes.
  const socket = new SimulatedSocket(initialFriends, center);
  const stats = new LiveStats(store);

  map.onUpdate = stats.countMapUpdate;
  socket.onMessage((m) => {
    stats.countMessage();
    store.apply(m);
  });

  return { store, map, scheduler, socket, stats };
}

export type LiveMap = ReturnType<typeof createLiveMap>;
