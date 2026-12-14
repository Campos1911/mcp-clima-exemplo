import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  FixtureWeatherProvider,
  OpenMeteoWeatherProvider,
  WeatherProviderError,
} from "../../src/weather/provider.js";

describe("FixtureWeatherProvider (coverage edges)", () => {
  let tempDir: string | undefined;

  afterEach(async () => {
    vi.restoreAllMocks();
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
      tempDir = undefined;
    }
  });

  it("should resolve coordinate locations and throw PROVIDER_UNAVAILABLE when forecast fixture is missing", async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "weather-fixtures-"));
    const provider = new FixtureWeatherProvider({ fixturesDir: tempDir });

    await expect(provider.getForecast("-23.5505,-46.6333", 3, "metric")).rejects.toMatchObject({
      name: "WeatherProviderError",
      code: "PROVIDER_UNAVAILABLE",
    });
  });

  it("should throw PROVIDER_UNAVAILABLE when current-weather fixture is missing for a coordinate location", async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "weather-fixtures-"));
    const provider = new FixtureWeatherProvider({ fixturesDir: tempDir });

    await expect(provider.getCurrentWeather("-23.5505,-46.6333", "metric")).rejects.toMatchObject({
      name: "WeatherProviderError",
      code: "PROVIDER_UNAVAILABLE",
    });
  });

  it("should throw PROVIDER_UNAVAILABLE when a forecast fixture has no daily payload", async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "weather-fixtures-"));
    await mkdir(path.join(tempDir, "geocoding"), { recursive: true });
    await mkdir(path.join(tempDir, "forecast"), { recursive: true });
    await writeFile(
      path.join(tempDir, "geocoding", "sao-paulo.json"),
      JSON.stringify({
        results: [
          {
            name: "São Paulo",
            country: "Brasil",
            admin1: "São Paulo",
            latitude: -23.5505,
            longitude: -46.6333,
            timezone: "America/Sao_Paulo",
          },
        ],
      }),
      "utf8",
    );
    await writeFile(
      path.join(tempDir, "forecast", "-23.5505_-46.6333_daily_metric_3.json"),
      JSON.stringify({}),
      "utf8",
    );

    const provider = new FixtureWeatherProvider({ fixturesDir: tempDir });

    await expect(provider.getForecast("São Paulo", 3, "metric")).rejects.toMatchObject({
      name: "WeatherProviderError",
      code: "PROVIDER_UNAVAILABLE",
    });
  });

  it("should throw PROVIDER_UNAVAILABLE when a current fixture has no current payload", async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "weather-fixtures-"));
    await mkdir(path.join(tempDir, "geocoding"), { recursive: true });
    await mkdir(path.join(tempDir, "forecast"), { recursive: true });
    await writeFile(
      path.join(tempDir, "geocoding", "sao-paulo.json"),
      JSON.stringify({
        results: [
          {
            name: "São Paulo",
            country: "Brasil",
            admin1: "São Paulo",
            latitude: -23.5505,
            longitude: -46.6333,
            timezone: "America/Sao_Paulo",
          },
        ],
      }),
      "utf8",
    );
    await writeFile(
      path.join(tempDir, "forecast", "-23.5505_-46.6333_current_metric.json"),
      JSON.stringify({}),
      "utf8",
    );

    const provider = new FixtureWeatherProvider({ fixturesDir: tempDir });

    await expect(provider.getCurrentWeather("São Paulo", "metric")).rejects.toMatchObject({
      name: "WeatherProviderError",
      code: "PROVIDER_UNAVAILABLE",
    });
  });

  it("should throw PROVIDER_UNAVAILABLE when a fixture file contains invalid JSON", async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "weather-fixtures-"));
    await mkdir(path.join(tempDir, "geocoding"), { recursive: true });
    await writeFile(path.join(tempDir, "geocoding", "sao-paulo.json"), "{nope", "utf8");

    const provider = new FixtureWeatherProvider({ fixturesDir: tempDir });

    await expect(provider.searchLocation("São Paulo", 1)).rejects.toMatchObject({
      name: "WeatherProviderError",
      code: "PROVIDER_UNAVAILABLE",
    });
  });
});

describe("OpenMeteoWeatherProvider (coverage edges)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should map non-abort fetch failures to PROVIDER_UNAVAILABLE", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("network down"));
    vi.stubGlobal("fetch", fetchMock);

    const provider = new OpenMeteoWeatherProvider({ timeoutMs: 50 });

    await expect(provider.searchLocation("São Paulo", 1)).rejects.toMatchObject({
      name: "WeatherProviderError",
      code: "PROVIDER_UNAVAILABLE",
    });
  });

  it("should map abort errors from fetch to PROVIDER_TIMEOUT", async () => {
    const abortError = new Error("aborted");
    abortError.name = "AbortError";
    const fetchMock = vi.fn().mockRejectedValue(abortError);
    vi.stubGlobal("fetch", fetchMock);

    const provider = new OpenMeteoWeatherProvider({ timeoutMs: 50 });

    await expect(provider.searchLocation("São Paulo", 1)).rejects.toMatchObject({
      name: "WeatherProviderError",
      code: "PROVIDER_TIMEOUT",
    });
  });

  it("should surface PROVIDER_UNAVAILABLE when forecast payload has no daily field", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          results: [
            {
              name: "São Paulo",
              country: "Brasil",
              admin1: "São Paulo",
              latitude: -23.5505,
              longitude: -46.6333,
              timezone: "America/Sao_Paulo",
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    ).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          results: [
            {
              name: "São Paulo",
              country: "Brasil",
              admin1: "São Paulo",
              latitude: -23.5505,
              longitude: -46.6333,
              timezone: "America/Sao_Paulo",
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    ).mockResolvedValueOnce(
      new Response(JSON.stringify({}), { status: 200, headers: { "content-type": "application/json" } }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const provider = new OpenMeteoWeatherProvider({ timeoutMs: 5000 });

    await expect(provider.getForecast("São Paulo", 3, "metric")).rejects.toMatchObject({
      name: "WeatherProviderError",
      code: "PROVIDER_UNAVAILABLE",
    });
  });
});
