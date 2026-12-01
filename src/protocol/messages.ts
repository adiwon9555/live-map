// The contract between the app and the server (doc §7).
// The simulator speaks exactly this protocol, so a real WebSocket can replace it later.

export type LatLng = { lat: number; lng: number };

export type Motion = 'still' | 'foot' | 'vehicle';

/** One location reading from a friend's phone. */
export type Fix = {
  lat: number;
  lng: number;
  /** accuracy in metres */
  acc: number;
  /** device time (ms). Only used to order one person's own trail */
  ts: number;
  heading?: number;
  motion: Motion;
};

export type Badges = { lowBattery?: boolean; approximate?: boolean };

export type FriendSnapshot = {
  userId: string;
  name: string;
  color: string;
  latest: Fix;
  trail: Fix[];
  serverTs: number;
};

export type ServerMessage =
  | { type: 'snapshot'; friends: FriendSnapshot[]; cursor: string }
  | { type: 'delta'; userId: string; fix: Fix; serverTs: number; badges?: Badges; cursor: string }
  | { type: 'status'; userId: string; status: 'stationary' | 'paused' | 'left'; serverTs: number }
  | { type: 'end'; sessionId: string };

export type ClientMessage =
  | { type: 'subscribe'; sessionId: string; cursor?: string }
  | { type: 'unsubscribe'; sessionId: string }
  | { type: 'ping' };
