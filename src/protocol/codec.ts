// The only place that knows the wire format (JSON for now).
// Swapping to a binary format later means changing this file only.
import type { ClientMessage, Fix, ServerMessage } from './messages';

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

function isFix(v: any): v is Fix {
  return v != null && isNum(v.lat) && isNum(v.lng) && isNum(v.acc) && isNum(v.ts) && isStr(v.motion);
}

function isServerMessage(m: any): m is ServerMessage {
  if (m == null || typeof m !== 'object') return false;
  switch (m.type) {
    case 'snapshot':
      return Array.isArray(m.friends) && isStr(m.cursor) &&
        m.friends.every((f: any) => isStr(f.userId) && isFix(f.latest) && Array.isArray(f.trail));
    case 'delta':
      return isStr(m.userId) && isFix(m.fix) && isNum(m.serverTs) && isStr(m.cursor);
    case 'status':
      return isStr(m.userId) && ['stationary', 'paused', 'left'].includes(m.status);
    case 'end':
      return isStr(m.sessionId);
    default:
      return false;
  }
}

/** Raw text from the network → typed message, or null if it's malformed (never throws). */
export function decode(raw: string): ServerMessage | null {
  try {
    const data = JSON.parse(raw);
    return isServerMessage(data) ? data : null;
  } catch {
    return null;
  }
}

export function encode(msg: ClientMessage | ServerMessage): string {
  return JSON.stringify(msg);
}
