import type { ServerMessage } from '../protocol/messages';

export type Unsubscribe = () => void;
export type ConnectionState = 'connected' | 'reconnecting' | 'offline';

/**
 * Viewer-side live connection (doc §6). The app only subscribes and listens:
 * pings, re-subscribing after a reconnect and cursors stay inside the implementation.
 * Locations are uploaded over HTTP by the native engine, not through this socket.
 *
 * Implementations: SimulatedSocket (this demo). A real WebSocket client would be a drop-in.
 */
export interface SocketClient {
  subscribe(sessionId: string, cursor?: string): void;
  unsubscribe(sessionId: string): void;
  onMessage(cb: (m: ServerMessage) => void): Unsubscribe;
  onStateChange(cb: (s: ConnectionState) => void): Unsubscribe;
}
