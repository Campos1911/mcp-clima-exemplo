import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import type { CurrentWeather, ResolvedLocation } from "../../src/weather/types.js";
import { FixtureWeatherProvider, WeatherProviderError } from "../../src/weather/provider.js";
import type { WeatherProvider } from "../../src/weather/provider.js";
import { createWeatherResources, ResourceReadError } from "../../src/handlers/resources.js";
import { createWeatherTools } from "../../src/handlers/tools.js";

const fixturesDir = fileURLToPath(new URL("../../fixtures", import.meta.url));

function makeLocation(overrides: Partial<ResolvedLocation> = {}): ResolvedLocation {
  return {
    name: "São Paulo",
    country: "Brazil",
    admin1: "São Paulo",
    latitude: -23.5505,
    longitude: -46.6333,
    timezone: "America/Sao_Paulo",
    slug: "sao-paulo-sao-paulo-brazil",
    ...overrides,
  };
}

function makeCurrent(overrides: Partial<CurrentWeather> = {}): CurrentWeather {
  return {
    location: makeLocation(),
    units: "metric",
    temperature: 24.3,
    apparentTemperature: 26.1,
    humidity: 58,
    windSpeed: 12.7,
    windDirection: 180,
    weatherCode: 2,
    description: "Parcialmente nublado",
    observedAt: "2026-12-12T10:00",
    source: "open-meteo",
    ...overrides,
  };
}

function makeProvider(overrides: Partial<WeatherProvider> = {}): WeatherProvider {
  return {
    searchLocation: vi.fn().mockResolvedValue([makeLocation()]),
    getCurrentWeather: vi.fn().mockResolvedValue(makeCurrent()),
    getForecast: vi.fn().mockResolvedValue({
      location: makeLocation(),
      units: "metric",
      days: [],
      source: "open-meteo",
    }),
    ...overrides,
  };
}

describe("createWeatherResources", () => {
  it("should expose the current weather resource template with json mime type when listing templates", () => {
    const resources = createWeatherResources({ provider: makeProvider() });

    expect(resources.templates()).toEqual([
      {
        uriTemplate: "weather://current/{slug}",
        name: "current-weather",
        description: "Clima atual para uma localidade identificada pelo slug.",
        mimeType: "application/json",
      },
    ]);
  });

  it("should return current weather snapshot json when reading weather://current/sao-paulo", async () => {
    const provider = makeProvider();
    const resources = createWeatherResources({ provider });

    const result = await resources.read("weather://current/sao-paulo");

    expect(result.contents).toHaveLength(1);
    expect(result.contents[0]).toMatchObject({
      uri: "weather://current/sao-paulo",
      mimeType: "application/json",
    });

    const payload = JSON.parse(result.contents[0].text) as Record<string, unknown>;
    expect(payload).toMatchObject({
      location: {
        name: "São Paulo",
        country: "Brazil",
        latitude: -23.5505,
        longitude: -46.6333,
      },
      temperature: 24.3,
      apparentTemperature: 26.1,
      humidity: 58,
      windSpeed: 12.7,
      weatherCode: 2,
      description: "Parcialmente nublado",
      units: "metric",
      source: "open-meteo",
      observedAt: "2026-12-12T10:00",
    });
    expect(provider.getCurrentWeather).toHaveBeenCalledWith("-23.5505,-46.6333", "metric");
  });

  it.each([
    {
      slug: "sao-paulo-sao-paulo-brazil",
      location: makeLocation(),
      query: "sao paulo",
    },
    {
      slug: "curitiba-parana-brazil",
      location: makeLocation({
        name: "Curitiba",
        admin1: "Paraná",
        latitude: -25.4278,
        longitude: -49.2731,
        timezone: "America/Sao_Paulo",
        slug: "curitiba-parana-brazil",
      }),
      query: "curitiba",
    },
  ])(
    "should resolve the canonical slug $slug when geocoding resolves only the city name",
    async ({ slug, location, query }) => {
      const provider = makeProvider({
        searchLocation: vi.fn(async (searchQuery: string) => {
          if (searchQuery === query) {
            return [location];
          }
          throw new WeatherProviderError(
            "LOCATION_NOT_FOUND",
            `Cidade não encontrada: ${searchQuery}`,
          );
        }),
        getCurrentWeather: vi.fn(async (weatherLocation: string) => {
          if (weatherLocation === `${location.latitude},${location.longitude}`) {
            return makeCurrent({ location });
          }
          throw new WeatherProviderError(
            "LOCATION_NOT_FOUND",
            `Cidade não encontrada: ${weatherLocation}`,
          );
        }),
      });
      const resources = createWeatherResources({ provider });

      const result = await resources.read(`weather://current/${slug}`);

      const payload = JSON.parse(result.contents[0].text) as CurrentWeather;
      expect(payload).toMatchObject({
        location: {
          name: location.name,
          admin1: location.admin1,
          country: location.country,
          slug,
        },
        units: "metric",
      });
      expect(provider.getCurrentWeather).toHaveBeenCalledWith(
        `${location.latitude},${location.longitude}`,
        "metric",
      );
    },
  );

  it("should read the canonical slug returned by get_current_weather through the tool to resource round-trip", async () => {
    const provider = new FixtureWeatherProvider({ fixturesDir });
    const tools = createWeatherTools({ provider });
    const currentWeatherTool = tools
      .definitions()
      .find((tool) => tool.name === "get_current_weather");
    if (!currentWeatherTool) {
      throw new Error("get_current_weather tool não registrada");
    }

    const toolResult = await currentWeatherTool.handler({ location: "São Paulo" });
    const resolved = toolResult.structuredContent.location as ResolvedLocation;
    expect(resolved.slug).toBe("sao-paulo-sao-paulo-brazil");

    const resources = createWeatherResources({ provider });
    const result = await resources.read(`weather://current/${resolved.slug}`);

    const payload = JSON.parse(result.contents[0].text) as CurrentWeather;
    expect(payload).toMatchObject({
      location: {
        name: "São Paulo",
        admin1: "São Paulo",
        country: "Brazil",
        slug: resolved.slug,
      },
      units: "metric",
      source: "open-meteo",
    });
    expect(typeof payload.temperature).toBe("number");
  });

  it("should throw -32602 when reading a slug that does not resolve to a location", async () => {
    const provider = makeProvider({
      getCurrentWeather: vi
        .fn()
        .mockRejectedValue(new WeatherProviderError("LOCATION_NOT_FOUND", "Cidade não encontrada: cidade inexistente")),
    });
    const resources = createWeatherResources({ provider });

    await expect(resources.read("weather://current/cidade-inexistente")).rejects.toMatchObject({
      code: -32602,
      message: expect.stringContaining("inválid"),
    });
  });

  it("should throw -32602 when reading a malformed slug with unsafe characters", async () => {
    const provider = makeProvider();
    const resources = createWeatherResources({ provider });

    await expect(resources.read("weather://current/Sao_Paulo")).rejects.toMatchObject({
      code: -32602,
    });
    await expect(resources.read("weather://current/../etc/passwd")).rejects.toMatchObject({
      code: -32602,
    });
    await expect(resources.read("weather://current/")).rejects.toMatchObject({
      code: -32602,
    });
    expect(provider.getCurrentWeather).not.toHaveBeenCalled();
  });

  it("should use cache for repeated reads of the same slug and serve stale data when provider fails", async () => {
    let nowMs = 1_000;
    const provider = makeProvider({
      getCurrentWeather: vi
        .fn()
        .mockResolvedValueOnce(makeCurrent())
        .mockRejectedValueOnce(new WeatherProviderError("PROVIDER_UNAVAILABLE", "down")),
    });
    const resources = createWeatherResources({
      provider,
      now: () => nowMs,
      cacheTtlMs: 600_000,
    });

    const first = await resources.read("weather://current/sao-paulo");
    const second = await resources.read("weather://current/sao-paulo");

    expect(provider.getCurrentWeather).toHaveBeenCalledTimes(1);
    const secondPayload = JSON.parse(second.contents[0].text) as { stale?: boolean; temperature: number };
    expect(secondPayload.temperature).toBe(24.3);
    expect(secondPayload.stale).not.toBe(true);

    nowMs = 1_000 + 600_000;
    const stale = await resources.read("weather://current/sao-paulo");

    expect(provider.getCurrentWeather).toHaveBeenCalledTimes(2);
    const stalePayload = JSON.parse(stale.contents[0].text) as { stale?: boolean; cachedAt?: string; temperature: number };
    expect(stalePayload).toMatchObject({
      temperature: 24.3,
      stale: true,
      cachedAt: "1970-01-01T00:00:01.000Z",
    });

    const firstPayload = JSON.parse(first.contents[0].text) as { stale?: boolean };
    expect(firstPayload.stale).toBeUndefined();
  });

  it("should throw -32602 ResourceReadError when URI does not match the current weather template", async () => {
    const provider = makeProvider();
    const resources = createWeatherResources({ provider });

    const error = await resources.read("weather://forecast/sao-paulo").catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ResourceReadError);
    expect(error).toMatchObject({ code: -32602 });
    expect(provider.getCurrentWeather).not.toHaveBeenCalled();
  });
});
