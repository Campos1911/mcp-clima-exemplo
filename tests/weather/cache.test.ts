import { describe, expect, it, vi } from "vitest";
import { TtlLruCache, buildWeatherCacheKey } from "../../src/weather/cache.js";

describe("TtlLruCache", () => {
  it("should load and return the value when the key is missing", async () => {
    const cache = new TtlLruCache<string>({ ttlMs: 600_000, maxEntries: 500, now: () => 1000 });
    const loader = vi.fn().mockResolvedValue("valor");

    const result = await cache.getOrLoad("k1", loader);

    expect(result).toEqual({ value: "valor", cachedAt: "1970-01-01T00:00:01.000Z", stale: false });
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it("should return the cached value without calling the loader when the key is fresh", async () => {
    const cache = new TtlLruCache<string>({ ttlMs: 600_000, maxEntries: 500, now: () => 1000 });
    const loader = vi.fn().mockResolvedValue("valor");

    await cache.getOrLoad("k1", loader);
    const result = await cache.getOrLoad("k1", loader);

    expect(result).toEqual({ value: "valor", cachedAt: "1970-01-01T00:00:01.000Z", stale: false });
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it("should reload the value when the cached entry is expired", async () => {
    let nowMs = 1_000;
    const cache = new TtlLruCache<string>({ ttlMs: 600_000, maxEntries: 500, now: () => nowMs });
    const loader = vi.fn().mockResolvedValueOnce("velho").mockResolvedValueOnce("novo");

    await cache.getOrLoad("k1", loader);
    nowMs = 1_000 + 600_000;
    const result = await cache.getOrLoad("k1", loader);

    expect(result).toEqual({
      value: "novo",
      cachedAt: "1970-01-01T00:10:01.000Z",
      stale: false,
    });
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("should return stale cached value when the loader fails after expiration", async () => {
    let nowMs = 1_000;
    const cache = new TtlLruCache<string>({ ttlMs: 600_000, maxEntries: 500, now: () => nowMs });
    const loader = vi
      .fn()
      .mockResolvedValueOnce("velho")
      .mockRejectedValueOnce(new Error("provider down"));

    await cache.getOrLoad("k1", loader);
    nowMs = 1_000 + 600_000;
    const result = await cache.getOrLoad("k1", loader);

    expect(result).toEqual({
      value: "velho",
      cachedAt: "1970-01-01T00:00:01.000Z",
      stale: true,
    });
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("should propagate the loader error when there is no cached value", async () => {
    const cache = new TtlLruCache<string>({ ttlMs: 600_000, maxEntries: 500, now: () => 1000 });
    const loader = vi.fn().mockRejectedValue(new Error("provider down"));

    await expect(cache.getOrLoad("k1", loader)).rejects.toThrow("provider down");
  });

  it("should deduplicate concurrent loads for the same key", async () => {
    let resolveLoader!: (value: string) => void;
    const loader = vi.fn().mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveLoader = resolve;
        }),
    );
    const cache = new TtlLruCache<string>({ ttlMs: 600_000, maxEntries: 500, now: () => 1000 });

    const first = cache.getOrLoad("k1", loader);
    const second = cache.getOrLoad("k1", loader);

    expect(loader).toHaveBeenCalledTimes(1);
    resolveLoader("valor");

    await expect(first).resolves.toEqual({
      value: "valor",
      cachedAt: "1970-01-01T00:00:01.000Z",
      stale: false,
    });
    await expect(second).resolves.toEqual({
      value: "valor",
      cachedAt: "1970-01-01T00:00:01.000Z",
      stale: false,
    });
  });

  it("should evict the least recently used entry when exceeding maxEntries", async () => {
    const cache = new TtlLruCache<string>({ ttlMs: 600_000, maxEntries: 2, now: () => 1000 });
    const loaderA = vi.fn().mockResolvedValue("a");
    const loaderB = vi.fn().mockResolvedValue("b");
    const loaderC = vi.fn().mockResolvedValue("c");
    const loaderA2 = vi.fn().mockResolvedValue("a2");

    await cache.getOrLoad("a", loaderA);
    await cache.getOrLoad("b", loaderB);
    await cache.getOrLoad("c", loaderC);
    const result = await cache.getOrLoad("a", loaderA2);

    expect(result.value).toBe("a2");
    expect(loaderA).toHaveBeenCalledTimes(1);
    expect(loaderA2).toHaveBeenCalledTimes(1);
  });

  it("should keep a recently accessed entry when evicting by LRU", async () => {
    const cache = new TtlLruCache<string>({ ttlMs: 600_000, maxEntries: 2, now: () => 1000 });
    const loaderA = vi.fn().mockResolvedValue("a");
    const loaderB = vi.fn().mockResolvedValue("b");
    const loaderC = vi.fn().mockResolvedValue("c");

    await cache.getOrLoad("a", loaderA);
    await cache.getOrLoad("b", loaderB);
    await cache.getOrLoad("a", loaderA);
    await cache.getOrLoad("c", loaderC);

    const resultA = await cache.getOrLoad("a", loaderA);
    const resultB = await cache.getOrLoad("b", loaderB);

    expect(resultA.value).toBe("a");
    expect(resultB.value).toBe("b");
    expect(loaderA).toHaveBeenCalledTimes(1);
    expect(loaderB).toHaveBeenCalledTimes(2);
  });

  it("should return stale to concurrent callers when the in-flight loader fails", async () => {
    let nowMs = 1_000;
    let rejectLoader!: (error: Error) => void;
    const loader = vi
      .fn()
      .mockResolvedValueOnce("velho")
      .mockImplementationOnce(
        () =>
          new Promise<string>((_resolve, reject) => {
            rejectLoader = reject;
          }),
      );

    const cache = new TtlLruCache<string>({ ttlMs: 600_000, maxEntries: 500, now: () => nowMs });
    await cache.getOrLoad("k1", loader);

    nowMs = 1_000 + 600_000;
    const first = cache.getOrLoad("k1", loader);
    const second = cache.getOrLoad("k1", loader);

    rejectLoader(new Error("provider down"));

    const expected = { value: "velho", cachedAt: "1970-01-01T00:00:01.000Z", stale: true };
    await expect(first).resolves.toEqual(expected);
    await expect(second).resolves.toEqual(expected);
    expect(loader).toHaveBeenCalledTimes(2);
  });
});

describe("buildWeatherCacheKey", () => {
  it("should build a deterministic key from latitude, longitude and units", () => {
    expect(buildWeatherCacheKey(-23.5505, -46.6333, "metric")).toBe(
      "weather:-23.5505:-46.6333:metric",
    );
  });
});
