interface CacheEntry<V> {
  value: V;
  expiresAt: number;
}

export interface LruTtlCacheOptions {
  maxEntries?: number;
  ttlMs?: number;
  sweepIntervalMs?: number;
}

/**
 * In-memory LRU + TTL cache with an unref'd background sweeper and explicit dispose().
 */
export class LruTtlCache<V> {
  private readonly store = new Map<string, CacheEntry<V>>();
  private readonly maxEntries: number;
  private readonly ttlMs: number;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(options: LruTtlCacheOptions = {}) {
    this.maxEntries = Math.max(1, options.maxEntries ?? 30);
    this.ttlMs = Math.max(1_000, options.ttlMs ?? 15 * 60 * 1000);
    const sweepIntervalMs = options.sweepIntervalMs ?? Math.min(this.ttlMs, 60_000);
    this.timer = setInterval(() => this.sweep(), sweepIntervalMs);
    this.timer.unref?.();
  }

  get(key: string): V | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() >= entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key: string, value: V): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, { value, expiresAt: Date.now() + this.ttlMs });
  }

  sweep(): void {
    const now = Date.now();
    for (const [key, entry] of this.store) {
      if (now >= entry.expiresAt) {
        this.store.delete(key);
      }
    }
  }

  get size(): number {
    return this.store.size;
  }

  dispose(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.store.clear();
  }
}
