import type { Units } from "./types.js";

export interface CacheOptions {
  ttlMs: number;
  maxEntries: number;
  now?: () => number;
}

export interface CacheLookup<T> {
  value: T;
  cachedAt: string;
  stale: boolean;
}

interface Entry<T> {
  value: T;
  expiresAt: number;
  cachedAt: string;
}

export function buildWeatherCacheKey(
  latitude: number,
  longitude: number,
  units: Units,
): string {
  return `weather:${latitude}:${longitude}:${units}`;
}

export class TtlLruCache<T> {
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly now: () => number;
  private readonly entries = new Map<string, Entry<T>>();
  private readonly inFlight = new Map<string, Promise<CacheLookup<T>>>();

  constructor(options: CacheOptions) {
    this.ttlMs = options.ttlMs;
    this.maxEntries = options.maxEntries;
    this.now = options.now ?? (() => Date.now());
  }

  async getOrLoad(key: string, loader: () => Promise<T>): Promise<CacheLookup<T>> {
    const nowMs = this.now();
    const existing = this.entries.get(key);
    if (existing && nowMs < existing.expiresAt) {
      this.entries.delete(key);
      this.entries.set(key, existing);
      return { value: existing.value, cachedAt: existing.cachedAt, stale: false };
    }

    const pending = this.inFlight.get(key);
    if (pending) {
      return pending;
    }

    const load = this.load(key, loader, existing, nowMs);
    this.inFlight.set(key, load);
    try {
      return await load;
    } finally {
      if (this.inFlight.get(key) === load) {
        this.inFlight.delete(key);
      }
    }
  }

  private async load(
    key: string,
    loader: () => Promise<T>,
    existing: Entry<T> | undefined,
    nowMs: number,
  ): Promise<CacheLookup<T>> {
    try {
      const value = await loader();
      const cachedAt = new Date(nowMs).toISOString();
      this.entries.delete(key);
      this.entries.set(key, { value, expiresAt: nowMs + this.ttlMs, cachedAt });
      this.evictOverflow();
      return { value, cachedAt, stale: false };
    } catch (error) {
      if (existing) {
        return { value: existing.value, cachedAt: existing.cachedAt, stale: true };
      }
      throw error;
    }
  }

  private evictOverflow(): void {
    while (this.entries.size > this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) {
        return;
      }
      this.entries.delete(oldestKey);
    }
  }
}
