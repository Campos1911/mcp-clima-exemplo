import { afterEach, describe, expect, it, vi } from "vitest";
import { describeWeatherCode } from "../../src/weather/types.js";
import { OpenMeteoWeatherProvider, WeatherProviderError } from "../../src/weather/provider.js";

describe("describeWeatherCode", () => {
  it("should return a pt-BR description when given a known WMO weather code", () => {
    expect(describeWeatherCode(0)).toBe("Céu limpo");
    expect(describeWeatherCode(1)).toBe("Predominantemente limpo");
    expect(describeWeatherCode(2)).toBe("Parcialmente nublado");
    expect(describeWeatherCode(3)).toBe("Encoberto");
    expect(describeWeatherCode(45)).toBe("Nevoeiro");
    expect(describeWeatherCode(48)).toBe("Nevoeiro com geada");
    expect(describeWeatherCode(51)).toBe("Garoa fraca");
    expect(describeWeatherCode(53)).toBe("Garoa moderada");
    expect(describeWeatherCode(55)).toBe("Garoa intensa");
    expect(describeWeatherCode(61)).toBe("Chuva fraca");
    expect(describeWeatherCode(63)).toBe("Chuva moderada");
    expect(describeWeatherCode(65)).toBe("Chuva forte");
    expect(describeWeatherCode(71)).toBe("Neve fraca");
    expect(describeWeatherCode(73)).toBe("Neve moderada");
    expect(describeWeatherCode(75)).toBe("Neve forte");
    expect(describeWeatherCode(80)).toBe("Pancadas de chuva fracas");
    expect(describeWeatherCode(81)).toBe("Pancadas de chuva moderadas");
    expect(describeWeatherCode(82)).toBe("Pancadas de chuva fortes");
    expect(describeWeatherCode(95)).toBe("Tempestade");
    expect(describeWeatherCode(96)).toBe("Tempestade com granizo fraco");
    expect(describeWeatherCode(99)).toBe("Tempestade com granizo forte");
  });

  it("should return a fallback description when given an unknown weather code", () => {
    expect(describeWeatherCode(999)).toBe("Condição desconhecida (código 999)");
  });
});

describe("OpenMeteoWeatherProvider", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should return normalized location candidates when searchLocation receives geocoding results", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        results: [
          {
            name: "Campinas",
            country: "Brazil",
            admin1: "São Paulo",
            latitude: -22.9056,
            longitude: -47.0608,
            timezone: "America/Sao_Paulo",
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const provider = new OpenMeteoWeatherProvider({ timeoutMs: 5000 });
    const results = await provider.searchLocation("Campinas", 5);

    expect(results).toEqual([
      {
        name: "Campinas",
        country: "Brazil",
        admin1: "São Paulo",
        latitude: -22.9056,
        longitude: -47.0608,
        timezone: "America/Sao_Paulo",
        slug: "campinas-sao-paulo-brazil",
      },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("https://geocoding-api.open-meteo.com/v1/search");
    expect(url).toContain("name=Campinas");
    expect(url).toContain("count=5");
    expect(url).toContain("language=pt");
    expect(url).toContain("format=json");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("should throw LOCATION_NOT_FOUND when searchLocation receives no geocoding results", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}));
    vi.stubGlobal("fetch", fetchMock);

    const provider = new OpenMeteoWeatherProvider({ timeoutMs: 5000 });

    await expect(provider.searchLocation("não-existe-xyz-123", 5)).rejects.toMatchObject({
      name: "WeatherProviderError",
      code: "LOCATION_NOT_FOUND",
    });
  });

  it("should throw PROVIDER_TIMEOUT when the provider request exceeds the configured timeout", async () => {
    const abortError = Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
    const fetchMock = vi.fn().mockRejectedValue(abortError);
    vi.stubGlobal("fetch", fetchMock);

    const provider = new OpenMeteoWeatherProvider({ timeoutMs: 1000 });

    await expect(provider.searchLocation("São Paulo", 1)).rejects.toMatchObject({
      name: "WeatherProviderError",
      code: "PROVIDER_TIMEOUT",
    });
  });

  it("should retry once when the provider times out and then succeed", async () => {
    const abortError = Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(abortError)
      .mockResolvedValueOnce(
        jsonResponse({
          results: [
            {
              name: "Curitiba",
              country: "Brazil",
              admin1: "Paraná",
              latitude: -25.4284,
              longitude: -49.2733,
              timezone: "America/Sao_Paulo",
            },
          ],
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const provider = new OpenMeteoWeatherProvider({ timeoutMs: 1000 });
    const results = await provider.searchLocation("Curitiba", 1);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(results[0]).toMatchObject({ name: "Curitiba", slug: "curitiba-parana-brazil" });
  });

  it("should retry once when the provider responds with a 5xx error and then succeed", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("upstream error", { status: 503 }))
      .mockResolvedValueOnce(
        jsonResponse({
          results: [
            {
              name: "Recife",
              country: "Brazil",
              admin1: "Pernambuco",
              latitude: -8.0539,
              longitude: -34.8811,
              timezone: "America/Recife",
            },
          ],
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const provider = new OpenMeteoWeatherProvider({ timeoutMs: 5000 });
    const results = await provider.searchLocation("Recife", 1);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(results[0]).toMatchObject({ name: "Recife", country: "Brazil" });
  });

  it("should request imperial units when getForecast is called with imperial", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          results: [
            {
              name: "Miami",
              country: "United States",
              admin1: "Florida",
              latitude: 25.7743,
              longitude: -80.1937,
              timezone: "America/New_York",
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          daily: {
            time: ["2026-12-12"],
            temperature_2m_min: [68.0],
            temperature_2m_max: [82.4],
            precipitation_sum: [0.1],
            weather_code: [1],
          },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const provider = new OpenMeteoWeatherProvider({ timeoutMs: 5000 });
    const result = await provider.getForecast("Miami", 1, "imperial");

    expect(result.units).toBe("imperial");
    const [forecastUrl] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(forecastUrl).toContain("temperature_unit=fahrenheit");
    expect(forecastUrl).toContain("wind_speed_unit=mph");
    expect(forecastUrl).toContain("precipitation_unit=inch");
  });

  it("should return normalized forecast when getForecast resolves a location name", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          results: [
            {
              name: "Porto Alegre",
              country: "Brazil",
              admin1: "Rio Grande do Sul",
              latitude: -30.0346,
              longitude: -51.2177,
              timezone: "America/Sao_Paulo",
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          daily: {
            time: ["2026-12-12", "2026-12-13", "2026-12-14"],
            temperature_2m_min: [18.1, 19.0, 17.5],
            temperature_2m_max: [27.4, 28.2, 26.9],
            precipitation_sum: [0.0, 5.2, 1.0],
            weather_code: [1, 63, 2],
          },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const provider = new OpenMeteoWeatherProvider({ timeoutMs: 5000 });
    const result = await provider.getForecast("Porto Alegre", 3, "metric");

    expect(result).toEqual({
      location: {
        name: "Porto Alegre",
        country: "Brazil",
        admin1: "Rio Grande do Sul",
        latitude: -30.0346,
        longitude: -51.2177,
        timezone: "America/Sao_Paulo",
        slug: "porto-alegre-rio-grande-do-sul-brazil",
      },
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
    });

    const [forecastUrl] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(forecastUrl).toContain("daily=temperature_2m_min");
    expect(forecastUrl).toContain("temperature_2m_max");
    expect(forecastUrl).toContain("precipitation_sum");
    expect(forecastUrl).toContain("weather_code");
    expect(forecastUrl).toContain("forecast_days=3");
    expect(forecastUrl).toContain("timezone=auto");
  });

  it("should return normalized current weather when getCurrentWeather resolves a location name", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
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
      )
      .mockResolvedValueOnce(
        jsonResponse({
          current: {
            time: "2026-12-12T10:00",
            temperature_2m: 24.3,
            apparent_temperature: 26.1,
            relative_humidity_2m: 58,
            wind_speed_10m: 12.7,
            wind_direction_10m: 180,
            weather_code: 2,
          },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const provider = new OpenMeteoWeatherProvider({ timeoutMs: 5000 });
    const result = await provider.getCurrentWeather("São Paulo", "metric");

    expect(result).toEqual({
      location: {
        name: "São Paulo",
        country: "Brazil",
        admin1: "São Paulo",
        latitude: -23.5505,
        longitude: -46.6333,
        timezone: "America/Sao_Paulo",
        slug: "sao-paulo-sao-paulo-brazil",
      },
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
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [forecastUrl] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(forecastUrl).toContain("https://api.open-meteo.com/v1/forecast");
    expect(forecastUrl).toContain("latitude=-23.5505");
    expect(forecastUrl).toContain("longitude=-46.6333");
    expect(forecastUrl).toContain("current=temperature_2m");
    expect(forecastUrl).toContain("apparent_temperature");
    expect(forecastUrl).toContain("relative_humidity_2m");
    expect(forecastUrl).toContain("wind_speed_10m");
    expect(forecastUrl).toContain("wind_direction_10m");
    expect(forecastUrl).toContain("weather_code");
    expect(forecastUrl).toContain("timezone=auto");
  });
});

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}
