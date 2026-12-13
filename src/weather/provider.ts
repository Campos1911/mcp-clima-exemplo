import { readFile } from "node:fs/promises";
import path from "node:path";
import { describeWeatherCode } from "./types.js";
import type { CurrentWeather, Forecast, ResolvedLocation, Units } from "./types.js";

export interface WeatherProvider {
  searchLocation(query: string, limit: number): Promise<ResolvedLocation[]>;
  getCurrentWeather(location: string, units: Units): Promise<CurrentWeather>;
  getForecast(location: string, days: number, units: Units): Promise<Forecast>;
}

export type WeatherProviderErrorCode =
  | "LOCATION_NOT_FOUND"
  | "PROVIDER_TIMEOUT"
  | "PROVIDER_UNAVAILABLE";

export class WeatherProviderError extends Error {
  readonly code: WeatherProviderErrorCode;

  constructor(code: WeatherProviderErrorCode, message: string) {
    super(message);
    this.name = "WeatherProviderError";
    this.code = code;
  }
}

export interface OpenMeteoWeatherProviderOptions {
  timeoutMs: number;
  fetchImpl?: typeof fetch;
  geocodingBaseUrl?: string;
  forecastBaseUrl?: string;
}

export interface FixtureWeatherProviderOptions {
  fixturesDir: string;
}

export interface CreateWeatherProviderOptions {
  offlineFixtures: boolean;
  weatherTimeoutMs: number;
  fixturesDir?: string;
}

interface GeocodingResult {
  name: string;
  country?: string;
  admin1?: string;
  latitude: number;
  longitude: number;
  timezone?: string;
}

interface GeocodingResponse {
  results?: GeocodingResult[];
}

interface ForecastCurrentResponse {
  current?: {
    time: string;
    temperature_2m: number;
    apparent_temperature: number;
    relative_humidity_2m: number;
    wind_speed_10m: number;
    wind_direction_10m: number;
    weather_code: number;
  };
}

interface ForecastDailyResponse {
  daily?: {
    time: string[];
    temperature_2m_min: number[];
    temperature_2m_max: number[];
    precipitation_sum: number[];
    weather_code: number[];
  };
}

function parseCoordinates(location: string): { latitude: number; longitude: number } | null {
  const match = location.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) {
    return null;
  }
  const latitude = Number(match[1]);
  const longitude = Number(match[2]);
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    return null;
  }
  return { latitude, longitude };
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function slugify(parts: Array<string | undefined>): string {
  return parts
    .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
    .join(" ")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function normalizeLocation(result: GeocodingResult): ResolvedLocation {
  const name = result.name;
  const country = result.country ?? "";
  const admin1 = result.admin1;
  return {
    name,
    country,
    ...(admin1 !== undefined ? { admin1 } : {}),
    latitude: result.latitude,
    longitude: result.longitude,
    timezone: result.timezone ?? "UTC",
    slug: slugify([name, admin1, country]),
  };
}

function resolveLocationFromCoordinates(
  coordinates: { latitude: number; longitude: number },
): ResolvedLocation {
  return {
    name: `${coordinates.latitude},${coordinates.longitude}`,
    country: "",
    latitude: coordinates.latitude,
    longitude: coordinates.longitude,
    timezone: "UTC",
    slug: slugify([String(coordinates.latitude), String(coordinates.longitude)]),
  };
}

export class OpenMeteoWeatherProvider implements WeatherProvider {
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly geocodingBaseUrl: string;
  private readonly forecastBaseUrl: string;

  constructor(options: OpenMeteoWeatherProviderOptions) {
    this.timeoutMs = options.timeoutMs;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.geocodingBaseUrl =
      options.geocodingBaseUrl ?? "https://geocoding-api.open-meteo.com/v1/search";
    this.forecastBaseUrl =
      options.forecastBaseUrl ?? "https://api.open-meteo.com/v1/forecast";
  }

  async searchLocation(query: string, limit: number): Promise<ResolvedLocation[]> {
    const url = new URL(this.geocodingBaseUrl);
    url.searchParams.set("name", query);
    url.searchParams.set("count", String(limit));
    url.searchParams.set("language", "pt");
    url.searchParams.set("format", "json");

    const body = await this.requestJson<GeocodingResponse>(url.toString());
    const results = body.results ?? [];
    if (results.length === 0) {
      throw new WeatherProviderError(
        "LOCATION_NOT_FOUND",
        `Cidade não encontrada: ${query}`,
      );
    }
    return results.map((result) => this.normalizeLocation(result));
  }

  async getCurrentWeather(location: string, units: Units): Promise<CurrentWeather> {
    const resolved = await this.resolveLocation(location);
    const url = new URL(this.forecastBaseUrl);
    url.searchParams.set("latitude", String(resolved.latitude));
    url.searchParams.set("longitude", String(resolved.longitude));
    url.searchParams.set(
      "current",
      "temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,wind_direction_10m,weather_code",
    );
    url.searchParams.set("timezone", "auto");
    this.applyUnits(url, units);

    const body = await this.requestJson<ForecastCurrentResponse>(url.toString());
    const current = body.current;
    if (!current) {
      throw new WeatherProviderError(
        "PROVIDER_UNAVAILABLE",
        "Resposta do provedor sem dados de clima atual.",
      );
    }

    return {
      location: resolved,
      units,
      temperature: current.temperature_2m,
      apparentTemperature: current.apparent_temperature,
      humidity: current.relative_humidity_2m,
      windSpeed: current.wind_speed_10m,
      windDirection: current.wind_direction_10m,
      weatherCode: current.weather_code,
      description: describeWeatherCode(current.weather_code),
      observedAt: current.time,
      source: "open-meteo",
    };
  }

  async getForecast(location: string, days: number, units: Units): Promise<Forecast> {
    const resolved = await this.resolveLocation(location);
    const url = new URL(this.forecastBaseUrl);
    url.searchParams.set("latitude", String(resolved.latitude));
    url.searchParams.set("longitude", String(resolved.longitude));
    url.searchParams.set(
      "daily",
      "temperature_2m_min,temperature_2m_max,precipitation_sum,weather_code",
    );
    url.searchParams.set("forecast_days", String(days));
    url.searchParams.set("timezone", "auto");
    this.applyUnits(url, units);

    const body = await this.requestJson<ForecastDailyResponse>(url.toString());
    const daily = body.daily;
    if (!daily) {
      throw new WeatherProviderError(
        "PROVIDER_UNAVAILABLE",
        "Resposta do provedor sem dados de previsão.",
      );
    }

    const count = daily.time.length;
    const forecastDays = Array.from({ length: count }, (_, index) => {
      const weatherCode = daily.weather_code[index];
      return {
        date: daily.time[index],
        tempMin: daily.temperature_2m_min[index],
        tempMax: daily.temperature_2m_max[index],
        precipitationMm: daily.precipitation_sum[index],
        weatherCode,
        description: describeWeatherCode(weatherCode),
      };
    });

    return {
      location: resolved,
      units,
      days: forecastDays,
      source: "open-meteo",
    };
  }

  private async resolveLocation(location: string): Promise<ResolvedLocation> {
    const coordinates = parseCoordinates(location);
    if (coordinates) {
      return resolveLocationFromCoordinates(coordinates);
    }
    const candidates = await this.searchLocation(location, 1);
    return candidates[0];
  }

  private applyUnits(url: URL, units: Units): void {
    if (units === "imperial") {
      url.searchParams.set("temperature_unit", "fahrenheit");
      url.searchParams.set("wind_speed_unit", "mph");
      url.searchParams.set("precipitation_unit", "inch");
    }
  }

  private async requestJson<T>(url: string): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await this.fetchWithTimeout(url);
        if (response.status >= 500) {
          lastError = new WeatherProviderError(
            "PROVIDER_UNAVAILABLE",
            `Provedor de clima indisponível (HTTP ${response.status}).`,
          );
          if (attempt === 0) {
            continue;
          }
          throw lastError;
        }
        if (!response.ok) {
          throw new WeatherProviderError(
            "PROVIDER_UNAVAILABLE",
            `Provedor de clima retornou erro (HTTP ${response.status}).`,
          );
        }
        return (await response.json()) as T;
      } catch (error) {
        const providerError = this.toProviderError(error);
        lastError = providerError;
        if (providerError.code !== "PROVIDER_TIMEOUT" || attempt === 1) {
          throw providerError;
        }
      }
    }
    throw this.toProviderError(lastError);
  }

  private toProviderError(error: unknown): WeatherProviderError {
    if (error instanceof WeatherProviderError) {
      return error;
    }
    if (isAbortError(error)) {
      return new WeatherProviderError(
        "PROVIDER_TIMEOUT",
        `Timeout ao consultar provedor após ${this.timeoutMs}ms.`,
      );
    }
    return new WeatherProviderError(
      "PROVIDER_UNAVAILABLE",
      "Falha ao consultar o provedor de clima.",
    );
  }

  private async fetchWithTimeout(url: string): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImpl(url, { signal: controller.signal });
    } catch (error) {
      if (isAbortError(error)) {
        throw new WeatherProviderError(
          "PROVIDER_TIMEOUT",
          `Timeout ao consultar provedor após ${this.timeoutMs}ms.`,
        );
      }
      throw new WeatherProviderError(
        "PROVIDER_UNAVAILABLE",
        "Falha ao consultar o provedor de clima.",
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private normalizeLocation(result: GeocodingResult): ResolvedLocation {
    return normalizeLocation(result);
  }

  private slugify(parts: Array<string | undefined>): string {
    return slugify(parts);
  }
}

export class FixtureWeatherProvider implements WeatherProvider {
  private readonly fixturesDir: string;

  constructor(options: FixtureWeatherProviderOptions) {
    this.fixturesDir = options.fixturesDir;
  }

  async searchLocation(query: string, limit: number): Promise<ResolvedLocation[]> {
    const fixtureName = slugify([query]);
    const body = await this.readFixtureJson<GeocodingResponse>(
      path.join(this.fixturesDir, "geocoding", `${fixtureName}.json`),
      { kind: "geocoding", query },
    );
    const results = (body.results ?? []).map((result) => normalizeLocation(result)).slice(0, limit);
    if (results.length === 0) {
      throw new WeatherProviderError(
        "LOCATION_NOT_FOUND",
        `Cidade não encontrada: ${query}`,
      );
    }
    return results;
  }

  async getCurrentWeather(location: string, units: Units): Promise<CurrentWeather> {
    const resolved = await this.resolveLocation(location);
    const body = await this.readFixtureJson<ForecastCurrentResponse>(
      path.join(
        this.fixturesDir,
        "forecast",
        `${resolved.latitude}_${resolved.longitude}_current_${units}.json`,
      ),
      { kind: "forecast-current", location: resolved.name, units },
    );
    const current = body.current;
    if (!current) {
      throw new WeatherProviderError(
        "PROVIDER_UNAVAILABLE",
        "Resposta do provedor sem dados de clima atual.",
      );
    }

    return {
      location: resolved,
      units,
      temperature: current.temperature_2m,
      apparentTemperature: current.apparent_temperature,
      humidity: current.relative_humidity_2m,
      windSpeed: current.wind_speed_10m,
      windDirection: current.wind_direction_10m,
      weatherCode: current.weather_code,
      description: describeWeatherCode(current.weather_code),
      observedAt: current.time,
      source: "open-meteo",
    };
  }

  async getForecast(location: string, days: number, units: Units): Promise<Forecast> {
    const resolved = await this.resolveLocation(location);
    const body = await this.readFixtureJson<ForecastDailyResponse>(
      path.join(
        this.fixturesDir,
        "forecast",
        `${resolved.latitude}_${resolved.longitude}_daily_${units}_${days}.json`,
      ),
      { kind: "forecast-daily", location: resolved.name, units, days },
    );
    const daily = body.daily;
    if (!daily) {
      throw new WeatherProviderError(
        "PROVIDER_UNAVAILABLE",
        "Resposta do provedor sem dados de previsão.",
      );
    }

    const count = daily.time.length;
    const forecastDays = Array.from({ length: count }, (_, index) => {
      const weatherCode = daily.weather_code[index];
      return {
        date: daily.time[index],
        tempMin: daily.temperature_2m_min[index],
        tempMax: daily.temperature_2m_max[index],
        precipitationMm: daily.precipitation_sum[index],
        weatherCode,
        description: describeWeatherCode(weatherCode),
      };
    });

    return {
      location: resolved,
      units,
      days: forecastDays,
      source: "open-meteo",
    };
  }

  private async resolveLocation(location: string): Promise<ResolvedLocation> {
    const coordinates = parseCoordinates(location);
    if (coordinates) {
      return resolveLocationFromCoordinates(coordinates);
    }
    const candidates = await this.searchLocation(location, 1);
    return candidates[0];
  }

  private async readFixtureJson<T>(
    fixturePath: string,
    context: { kind: "geocoding"; query: string } | { kind: "forecast-current"; location: string; units: Units } | { kind: "forecast-daily"; location: string; units: Units; days: number },
  ): Promise<T> {
    try {
      const raw = await readFile(fixturePath, "utf8");
      return JSON.parse(raw) as T;
    } catch (error) {
      if (isMissingFileError(error)) {
        if (context.kind === "geocoding") {
          throw new WeatherProviderError(
            "LOCATION_NOT_FOUND",
            `Cidade não encontrada: ${context.query}`,
          );
        }
        throw new WeatherProviderError(
          "PROVIDER_UNAVAILABLE",
          `Fixture offline não encontrada para ${context.kind}: ${path.basename(fixturePath)}`,
        );
      }
      throw new WeatherProviderError(
        "PROVIDER_UNAVAILABLE",
        `Falha ao ler fixture offline: ${path.basename(fixturePath)}`,
      );
    }
  }
}

export function createWeatherProvider(options: CreateWeatherProviderOptions): WeatherProvider {
  if (options.offlineFixtures) {
    return new FixtureWeatherProvider({
      fixturesDir: options.fixturesDir ?? path.resolve("fixtures"),
    });
  }
  return new OpenMeteoWeatherProvider({ timeoutMs: options.weatherTimeoutMs });
}

function isMissingFileError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "ENOENT"
  );
}
