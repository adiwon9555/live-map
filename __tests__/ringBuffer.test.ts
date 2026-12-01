import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { RingBuffer } from '../src/domain/ringBuffer';

describe('RingBuffer', () => {
  it('keeps items oldest → newest', () => {
    const r = new RingBuffer<number>(5);
    [1, 2, 3].forEach((n) => r.push(n));
    assert.deepEqual(r.toArray(), [1, 2, 3]);
    assert.equal(r.last(), 3);
  });

  it('overwrites the oldest item when full', () => {
    const r = new RingBuffer<number>(3);
    [1, 2, 3, 4, 5].forEach((n) => r.push(n));
    assert.deepEqual(r.toArray(), [3, 4, 5]);
    assert.equal(r.size, 3);
  });

  it('inserts a late item in order', () => {
    const r = new RingBuffer<number>(5);
    [10, 20, 40].forEach((n) => r.push(n));
    r.insertSorted(30, (n) => n);
    assert.deepEqual(r.toArray(), [10, 20, 30, 40]);
  });

  it('drops a late item older than everything when full', () => {
    const r = new RingBuffer<number>(3);
    [10, 20, 30].forEach((n) => r.push(n));
    r.insertSorted(5, (n) => n);
    assert.deepEqual(r.toArray(), [10, 20, 30]);
  });

  it('evicts the oldest when inserting into a full buffer', () => {
    const r = new RingBuffer<number>(3);
    [10, 20, 40].forEach((n) => r.push(n));
    r.insertSorted(30, (n) => n);
    assert.deepEqual(r.toArray(), [20, 30, 40]);
  });
});
