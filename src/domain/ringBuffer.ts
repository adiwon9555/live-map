/**
 * Fixed-size list that overwrites its oldest item when full.
 * Used for trails: memory stays constant however long the event runs,
 * and adding a point is a single write (no array shifting).
 */
export class RingBuffer<T> {
  private items: (T | undefined)[];
  private next = 0;
  private count = 0;

  constructor(readonly capacity: number) {
    if (capacity < 1) throw new Error('capacity must be >= 1');
    this.items = new Array(capacity);
  }

  get size(): number {
    return this.count;
  }

  push(item: T): void {
    this.items[this.next] = item;
    this.next = (this.next + 1) % this.capacity;
    this.count = Math.min(this.count + 1, this.capacity);
  }

  /** Newest item, or undefined when empty. */
  last(): T | undefined {
    if (this.count === 0) return undefined;
    return this.items[(this.next - 1 + this.capacity) % this.capacity];
  }

  /** Oldest → newest. */
  toArray(): T[] {
    const out: T[] = new Array(this.count);
    const start = (this.next - this.count + this.capacity) % this.capacity;
    for (let i = 0; i < this.count; i++) out[i] = this.items[(start + i) % this.capacity] as T;
    return out;
  }

  /**
   * Insert keeping order by `key` (used for late fixes from an offline backlog).
   * Rare and bounded by capacity, so an O(n) rebuild is fine.
   * If the buffer is full and the item is older than everything, it is dropped.
   */
  insertSorted(item: T, key: (t: T) => number): void {
    const arr = this.toArray();
    const k = key(item);
    if (this.count === this.capacity && arr.length > 0 && k < key(arr[0])) return;
    let i = arr.length;
    while (i > 0 && key(arr[i - 1]) > k) i--;
    arr.splice(i, 0, item);
    const keep = arr.slice(Math.max(0, arr.length - this.capacity));
    this.items = new Array(this.capacity);
    this.next = 0;
    this.count = 0;
    for (const t of keep) this.push(t);
  }

  clear(): void {
    this.items = new Array(this.capacity);
    this.next = 0;
    this.count = 0;
  }
}
