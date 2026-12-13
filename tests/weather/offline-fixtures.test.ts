import { afterEach, describe, expect, it, vi } from "vitest";
import { fileURLToPath } from "node:url";
import {
  FixtureWeatherProvider,
  createWeatherProvider,
} from "../../src/weather/provider.js";

const fixturesDir = fileURLToPath(new URL("../../fixtures", import.meta.url));

describe("FixtureWeatherProvider", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should return normalized location candidates from versioned geocoding fixtures without network access", async () => {
    const fetchMock = vi.fn(() => {
      throw new Error("network should not be used in offline mode");
    });
    vi.stubGlobal("fetch", fetchMock);

    const provider = new FixtureWeatherProvider({ fixturesDir });
    const results = await provider.searchLocation("São Paulo", 5);

    expect(results[0]).toMatchObject({
      name: "São Paulo",
      country: "Brazil",
      admin1: "São Paulo",
      latitude: -23.5505,
      longitude: -46.6333,
      timezone: "America/Sao_Paulo",
      slug: "sao-paulo-sao-paulo-brazil",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("should return normalized current weather from versioned fixtures without network access", async () => {
    const fetchMock = vi.fn(() => {
      throw new Error("network should not be used in offline mode");
    });
    vi.stubGlobal("fetch", fetchMock);

    const provider = new FixtureWeatherProvider({ fixturesDir });
    const result = await provider.getCurrentWeather("São Paulo", "metric");

    expect(result).toMatchObject({
      location: {
        name: "São Paulo",
        country: "Brazil",
        latitude: -23.5505,
        longitude: -46.6333,
        timezone: "America/Sao_Paulo",
      },
      units: "metric",
      source: "open-meteo",
    });
    expect(typeof result.temperature).toBe("number");
    expect(typeof result.apparentTemperature).toBe("number");
    expect(typeof result.humidity).toBe("number");
    expect(typeof result.windSpeed).toBe("number");
    expect(typeof result.windDirection).toBe("number");
    expect(typeof result.weatherCode).toBe("number");
    expect(typeof result.description).toBe("string");
    expect(typeof result.observedAt).toBe("string");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("should return normalized forecast from versioned fixtures without network access", async () => {
    const fetchMock = vi.fn(() => {
      throw new Error("network should not be used in offline mode");
    });
    vi.stubGlobal("fetch", fetchMock);

    const provider = new FixtureWeatherProvider({ fixturesDir });
    const result = await provider.getForecast("São Paulo", 3, "metric");

    expect(result.location).toMatchObject({
      name: "São Paulo",
      country: "Brazil",
    });
    expect(result.units).toBe("metric");
    expect(result.source).toBe("open-meteo");
    expect(result.days).toHaveLength(3);
    expect(result.days[0]).toMatchObject({
      date: expect.any(String),
      tempMin: expect.any(Number),
      tempMax: expect.any(Number),
      precipitationMm: expect.any(Number),
      weatherCode: expect.any(Number),
      description: expect.any(String),
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("should throw LOCATION_NOT_FOUND when no offline geocoding fixture matches the location", async () => {
    const provider = new FixtureWeatherProvider({ fixturesDir });

    await expect(provider.searchLocation("Cidade Inexistente XYZ", 5)).rejects.toMatchObject({
      name: "WeatherProviderError",
      code: "LOCATION_NOT_FOUND",
    });
  });
});

describe("createWeatherProvider", () => {
  it("should create an offline fixture provider when offlineFixtures is true", async () => {
    const fetchMock = vi.fn(() => {
      throw new Error("network should not be used in offline mode");
    });
    vi.stubGlobal("fetch", fetchMock);

    const provider = createWeatherProvider({
      offlineFixtures: true,
      weatherTimeoutMs: 5000,
      fixturesDir,
    });

    const result = await provider.searchLocation("São Paulo", 1);
    expect(result[0]?.name).toBe("São Paulo");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("should create an Open-Meteo provider when offlineFixtures is false", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          results: [
            {
              name: "São Paulo",
              country: "Brazil",
              admin1: "São Paulo",
              latitude: -23.5505,
              longitude: -46.6333,
              timezone: "America/Sao_Paulo",
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const provider = createWeatherProvider({
      offlineFixtures: false,
      weatherTimeoutMs: 5000,
    });

    const result = await provider.searchLocation("São Paulo", 1);
    expect(result[0]?.name).toBe("São Paulo");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
