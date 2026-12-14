import { describe, expect, it, vi } from "vitest";
import type { CurrentWeather, Forecast, ResolvedLocation } from "../../src/weather/types.js";
import { WeatherProviderError } from "../../src/weather/provider.js";
import type { WeatherProvider } from "../../src/weather/provider.js";
import { createWeatherTools } from "../../src/handlers/tools.js";

function makeLocation(overrides: Partial<ResolvedLocation> = {}): ResolvedLocation {
  return {
    name: "São Paulo",
    country: "Brasil",
    admin1: "São Paulo",
    latitude: -23.5505,
    longitude: -46.6333,
    timezone: "America/Sao_Paulo",
    slug: "sao-paulo-sao-paulo-brasil",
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

function makeForecast(overrides: Partial<Forecast> = {}): Forecast {
  return {
    location: makeLocation(),
    units: "metric",
    days: [
      {
        date: "2026-12-12",
        tempMin: 18.1,
        tempMax: 27.4,
        precipitationMm: 0.0,
        weatherCode: 1,
        description: "Predominantemente limpo",
      },
      {
        date: "2026-12-13",
        tempMin: 19.0,
        tempMax: 28.2,
        precipitationMm: 5.2,
        weatherCode: 63,
        description: "Chuva moderada",
      },
      {
        date: "2026-12-14",
        tempMin: 17.5,
        tempMax: 26.9,
        precipitationMm: 1.0,
        weatherCode: 2,
        description: "Parcialmente nublado",
      },
    ],
    source: "open-meteo",
    ...overrides,
  };
}

function makeProvider(overrides: Partial<WeatherProvider> = {}): WeatherProvider {
  return {
    searchLocation: vi.fn().mockResolvedValue([makeLocation()]),
    getCurrentWeather: vi.fn().mockResolvedValue(makeCurrent()),
    getForecast: vi.fn().mockResolvedValue(makeForecast()),
    ...overrides,
  };
}

describe("createWeatherTools", () => {
  it("should expose 3 tools with object input schemas when listing definitions", () => {
    const tools = createWeatherTools({ provider: makeProvider() });
    const definitions = tools.definitions();

    expect(definitions.map((tool) => tool.name)).toEqual([
      "get_current_weather",
      "get_forecast",
      "search_location",
    ]);
    for (const tool of definitions) {
      expect(tool.inputSchema.type).toBe("object");
      expect(typeof tool.description).toBe("string");
      expect(tool.description.length).toBeGreaterThan(0);
      expect(tool.outputSchema).toBeDefined();
    }
  });

  it("should return text content and structured current weather when get_current_weather succeeds", async () => {
    const provider = makeProvider();
    const tools = createWeatherTools({ provider });
    const tool = tools.definitions().find((item) => item.name === "get_current_weather");
    if (!tool) {
      throw new Error("tool not found");
    }

    const result = await tool.handler({ location: "São Paulo" });

    expect(result.isError).toBeUndefined();
    expect(result.content[0]).toMatchObject({ type: "text" });
    expect(result.content[0].text).toContain("São Paulo");
    expect(result.structuredContent).toMatchObject({
      location: {
        name: "São Paulo",
        country: "Brasil",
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
    });
  });

  it("should return validation error when get_current_weather receives an empty location", async () => {
    const provider = makeProvider();
    const tools = createWeatherTools({ provider });
    const tool = tools.definitions().find((item) => item.name === "get_current_weather");
    if (!tool) {
      throw new Error("tool not found");
    }

    const result = await tool.handler({ location: "" });

    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({ code: "INVALID_PARAMS" });
    expect(result.content[0].text.toLowerCase()).toContain("inválid");
  });

  it("should pass imperial units and return imperial weather when get_current_weather receives units imperial", async () => {
    const provider = makeProvider({
      getCurrentWeather: vi.fn().mockResolvedValue(
        makeCurrent({ units: "imperial", temperature: 75.7, apparentTemperature: 79.0, windSpeed: 7.9 }),
      ),
    });
    const tools = createWeatherTools({ provider });
    const tool = tools.definitions().find((item) => item.name === "get_current_weather");
    if (!tool) {
      throw new Error("tool not found");
    }

    const result = await tool.handler({ location: "Miami", units: "imperial" });

    expect(provider.getCurrentWeather).toHaveBeenCalledWith("Miami", "imperial");
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toMatchObject({
      units: "imperial",
      temperature: 75.7,
    });
    expect(result.content[0].text).toContain("°F");
  });

  it("should default to 3 days and return structured forecast when get_forecast receives only location", async () => {
    const provider = makeProvider();
    const tools = createWeatherTools({ provider });
    const tool = tools.definitions().find((item) => item.name === "get_forecast");
    if (!tool) {
      throw new Error("tool not found");
    }

    const result = await tool.handler({ location: "São Paulo" });

    expect(provider.getForecast).toHaveBeenCalledWith("São Paulo", 3, "metric");
    expect(result.isError).toBeUndefined();
    expect(result.content[0]).toMatchObject({ type: "text" });
    expect(result.content[0].text).toContain("São Paulo");
    const structured = result.structuredContent as { days: unknown[]; location: { name: string } };
    expect(structured.days).toHaveLength(3);
    expect(structured.location.name).toBe("São Paulo");
  });

  it("should accept 7 days and reject 8 days for get_forecast", async () => {
    const provider = makeProvider({
      getForecast: vi.fn().mockResolvedValue(
        makeForecast({
          days: Array.from({ length: 7 }, (_, index) => ({
            date: `2026-12-1${index + 2}`,
            tempMin: 18,
            tempMax: 27,
            precipitationMm: 0,
            weatherCode: 1,
            description: "Predominantemente limpo",
          })),
        }),
      ),
    });
    const tools = createWeatherTools({ provider });
    const tool = tools.definitions().find((item) => item.name === "get_forecast");
    if (!tool) {
      throw new Error("tool not found");
    }

    const ok = await tool.handler({ location: "São Paulo", days: 7 });
    expect(ok.isError).toBeUndefined();
    expect(provider.getForecast).toHaveBeenCalledWith("São Paulo", 7, "metric");

    const invalid = await tool.handler({ location: "São Paulo", days: 8 });
    expect(invalid.isError).toBe(true);
    expect(invalid.structuredContent).toMatchObject({ code: "INVALID_PARAMS" });
  });

  it("should return location candidates with coordinates and timezone when search_location succeeds", async () => {
    const provider = makeProvider({
      searchLocation: vi.fn().mockResolvedValue([
        makeLocation({
          name: "Campinas",
          admin1: "São Paulo",
          country: "Brasil",
          latitude: -22.9056,
          longitude: -47.0608,
          timezone: "America/Sao_Paulo",
          slug: "campinas-sao-paulo-brasil",
        }),
      ]),
    });
    const tools = createWeatherTools({ provider });
    const tool = tools.definitions().find((item) => item.name === "search_location");
    if (!tool) {
      throw new Error("tool not found");
    }

    const result = await tool.handler({ query: "Campinas" });

    expect(provider.searchLocation).toHaveBeenCalledWith("Campinas", 5);
    expect(result.isError).toBeUndefined();
    expect(result.content[0]).toMatchObject({ type: "text" });
    expect(result.structuredContent).toMatchObject({
      results: [
        {
          name: "Campinas",
          latitude: -22.9056,
          longitude: -47.0608,
          timezone: "America/Sao_Paulo",
        },
      ],
    });
  });

  it("should return LOCATION_NOT_FOUND as tool error when provider cannot resolve location", async () => {
    const provider = makeProvider({
      getCurrentWeather: vi
        .fn()
        .mockRejectedValue(new WeatherProviderError("LOCATION_NOT_FOUND", "Cidade não encontrada: não-existe-xyz-123")),
    });
    const tools = createWeatherTools({ provider });
    const tool = tools.definitions().find((item) => item.name === "get_current_weather");
    if (!tool) {
      throw new Error("tool not found");
    }

    const result = await tool.handler({ location: "não-existe-xyz-123" });

    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({ code: "LOCATION_NOT_FOUND" });
    expect(result.content[0].text).toContain("não-existe-xyz-123");
  });

  it("should use cache for repeated current weather calls and serve stale data when provider fails after expiry", async () => {
    let nowMs = 1_000;
    const provider = makeProvider({
      getCurrentWeather: vi
        .fn()
        .mockResolvedValueOnce(makeCurrent())
        .mockRejectedValueOnce(new WeatherProviderError("PROVIDER_UNAVAILABLE", "down")),
    });
    const tools = createWeatherTools({ provider, now: () => nowMs, cacheTtlMs: 600_000 });
    const tool = tools.definitions().find((item) => item.name === "get_current_weather");
    if (!tool) {
      throw new Error("tool not found");
    }

    const first = await tool.handler({ location: "São Paulo", units: "metric" });
    const second = await tool.handler({ location: "São Paulo", units: "metric" });

    expect(provider.getCurrentWeather).toHaveBeenCalledTimes(1);
    expect(second.isError).toBeUndefined();
    expect(second.structuredContent).toMatchObject({ temperature: 24.3 });
    expect((second.structuredContent as { stale?: boolean }).stale).not.toBe(true);

    nowMs = 1_000 + 600_000;
    const stale = await tool.handler({ location: "São Paulo", units: "metric" });

    expect(provider.getCurrentWeather).toHaveBeenCalledTimes(2);
    expect(stale.isError).toBeUndefined();
    expect(stale.structuredContent).toMatchObject({
      temperature: 24.3,
      stale: true,
      cachedAt: "1970-01-01T00:00:01.000Z",
    });
    expect(stale.content[0].text.toLowerCase()).toContain("cache");
    expect(first.structuredContent).toMatchObject({ temperature: 24.3 });
  });

  it("should map provider timeout errors to isError tool results", async () => {
    const provider = makeProvider({
      getForecast: vi
        .fn()
        .mockRejectedValue(new WeatherProviderError("PROVIDER_TIMEOUT", "Timeout ao consultar provedor após 5000ms.")),
    });
    const tools = createWeatherTools({ provider });
    const tool = tools.definitions().find((item) => item.name === "get_forecast");
    if (!tool) {
      throw new Error("tool not found");
    }

    const result = await tool.handler({ location: "São Paulo" });

    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({ code: "PROVIDER_TIMEOUT" });
    expect(result.content[0].text).toContain("Timeout");
  });

  it("should return validation error when search_location receives invalid limit", async () => {
    const provider = makeProvider();
    const tools = createWeatherTools({ provider });
    const tool = tools.definitions().find((item) => item.name === "search_location");
    if (!tool) {
      throw new Error("tool not found");
    }

    const result = await tool.handler({ query: "Campinas", limit: 0 });

    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({ code: "INVALID_PARAMS" });
    expect(provider.searchLocation).not.toHaveBeenCalled();
  });

  it("should return LOCATION_NOT_FOUND when search_location provider cannot find the place", async () => {
    const provider = makeProvider({
      searchLocation: vi
        .fn()
        .mockRejectedValue(new WeatherProviderError("LOCATION_NOT_FOUND", "Cidade não encontrada: xyz")),
    });
    const tools = createWeatherTools({ provider });
    const tool = tools.definitions().find((item) => item.name === "search_location");
    if (!tool) {
      throw new Error("tool not found");
    }

    const result = await tool.handler({ query: "xyz" });

    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({ code: "LOCATION_NOT_FOUND" });
  });

  it("should serve stale forecast when provider fails after a cached forecast", async () => {
    let nowMs = 1_000;
    const provider = makeProvider({
      getForecast: vi
        .fn()
        .mockResolvedValueOnce(makeForecast())
        .mockRejectedValueOnce(new WeatherProviderError("PROVIDER_UNAVAILABLE", "down")),
    });
    const tools = createWeatherTools({ provider, now: () => nowMs, cacheTtlMs: 600_000 });
    const tool = tools.definitions().find((item) => item.name === "get_forecast");
    if (!tool) {
      throw new Error("tool not found");
    }

    await tool.handler({ location: "São Paulo", days: 3, units: "metric" });
    nowMs = 1_000 + 600_000;
    const stale = await tool.handler({ location: "São Paulo", days: 3, units: "metric" });

    expect(provider.getForecast).toHaveBeenCalledTimes(2);
    expect(stale.isError).toBeUndefined();
    expect(stale.structuredContent).toMatchObject({
      stale: true,
      cachedAt: "1970-01-01T00:00:01.000Z",
    });
  });
});
