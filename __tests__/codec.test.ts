import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decode, encode } from '../src/protocol/codec';

describe('codec', () => {
  it('round-trips a valid delta', () => {
    const msg = {
      type: 'delta' as const,
      userId: 'u1',
      fix: { lat: 12.97, lng: 77.59, acc: 8, ts: 1, motion: 'foot' as const },
      serverTs: 2,
      cursor: '7',
    };
    assert.deepEqual(decode(encode(msg)), msg);
  });

  it('rejects malformed input instead of throwing', () => {
    assert.equal(decode('not json'), null);
    assert.equal(decode(JSON.stringify({ type: 'delta', userId: 'u1' })), null);
    assert.equal(decode(JSON.stringify({ type: 'unknown' })), null);
  });
});
