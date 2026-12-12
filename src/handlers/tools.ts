import { z } from "zod";
import type { WeatherProvider, WeatherProviderErrorCode } from "../weather/provider.js";
import { WeatherProviderError } from "../weather/provider.js";
import { TtlLruCache } from "../weather/cache.js";
import type { CurrentWeather, Forecast, Units } from "../weather/types.js";

export interface ToolTextContent {
  type: "text";
  text: string;
}

export interface ToolResult {
  content: ToolTextContent[];
  structuredContent: Record<string, unknown>;
  isError?: boolean;
}

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  handler: (args: unknown) => Promise<ToolResult>;
}

export interface WeatherTools {
  definitions(): ToolDefinition[];
}

export interface CreateWeatherToolsOptions {
  provider: WeatherProvider;
  cacheTtlMs?: number;
  cacheMaxEntries?: number;
  now?: () => number;
}

export const unitsSchema = z.enum(["metric", "imperial"]);

export const resolvedLocationSchema = z.object({
  name: z.string(),
  country: z.string(),
  admin1: z.string().optional(),
  latitude: z.number(),
  longitude: z.number(),
  timezone: z.string(),
  slug: z.string(),
});

export const currentWeatherInputSchema = z.object({
  location: z.string().trim().min(1).max(120),
  units: unitsSchema.optional(),
});

export const currentWeatherOutputSchema = z.object({
  location: resolvedLocationSchema,
  units: unitsSchema,
  temperature: z.number(),
  apparentTemperature: z.number(),
  humidity: z.number(),
  windSpeed: z.number(),
  windDirection: z.number(),
  weatherCode: z.number(),
  description: z.string(),
  observedAt: z.string(),
  source: z.literal("open-meteo"),
  stale: z.boolean().optional(),
  cachedAt: z.string().optional(),
});

export const forecastInputSchema = z.object({
  location: z.string().trim().min(1).max(120),
  days: z.number().int().min(1).max(7).optional(),
  units: unitsSchema.optional(),
});

export const forecastDaySchema = z.object({
  date: z.string(),
  tempMin: z.number(),
  tempMax: z.number(),
  precipitationMm: z.number(),
  weatherCode: z.number(),
  description: z.string(),
});

export const forecastOutputSchema = z.object({
  location: resolvedLocationSchema,
  units: unitsSchema,
  days: z.array(forecastDaySchema),
  source: z.literal("open-meteo"),
  stale: z.boolean().optional(),
  cachedAt: z.string().optional(),
});

export const searchLocationInputSchema = z.object({
  query: z.string().trim().min(1).max(120),
  limit: z.number().int().min(1).max(10).optional(),
});

export const searchLocationOutputSchema = z.object({
  results: z.array(resolvedLocationSchema),
});

function toJsonSchema(schema: z.ZodType): Record<string, unknown> {
  return z.toJSONSchema(schema) as Record<string, unknown>;
}

function textResult(text: string, structuredContent: Record<string, unknown>): ToolResult {
  return {
    content: [{ type: "text", text }],
    structuredContent,
  };
}

function errorResult(code: string, message: string): ToolResult {
  return {
    content: [{ type: "text", text: message }],
    isError: true,
    structuredContent: { code, message },
  };
}

function validationError(message: string): ToolResult {
  return {
    content: [{ type: "text", text: message }],
    isError: true,
    structuredContent: { code: "INVALID_PARAMS", message },
  };
}

function formatValidationError(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) {
    return "Parâmetros inválidos.";
  }
  const path = issue.path.length > 0 ? issue.path.join(".") : "input";
  return `Parâmetro inválido: ${path} - ${issue.message}`;
}

function asErrorResult(error: unknown): ToolResult {
  if (error instanceof WeatherProviderError) {
    return errorResult(error.code, error.message);
  }
  const message = error instanceof Error ? error.message : "Erro interno inesperado.";
  return errorResult("PROVIDER_UNAVAILABLE", message);
}

function formatCurrentWeatherText(weather: CurrentWeather): string {
  const location = formatLocation(weather.location);
  const staleNote = weather.stale ? " (dados em cache por indisponibilidade do provedor)" : "";
  return `${location}: ${weather.temperature} °${weather.units === "imperial" ? "F" : "C"}, ${weather.description}. Sensação ${weather.apparentTemperature} °${weather.units === "imperial" ? "F" : "C"}, umidade ${weather.humidity}%, vento ${weather.windSpeed} ${weather.units === "imperial" ? "mph" : "km/h"}.${staleNote}`;
}

function formatForecastText(forecast: Forecast): string {
  const location = formatLocation(forecast.location);
  const unit = forecast.units === "imperial" ? "°F" : "°C";
  const staleNote = forecast.stale ? " (dados em cache por indisponibilidade do provedor)" : "";
  const days = forecast.days
    .map((day) => `${day.date}: ${day.tempMin}-${day.tempMax}${unit}, ${day.description}`)
    .join(" | ");
  return `Previsão para ${location} (${forecast.days.length} dia(s))${staleNote}: ${days}`;
}

function formatLocation(location: { name: string; admin1?: string; country: string }): string {
  return [location.name, location.admin1, location.country].filter(Boolean).join(", ");
}

function normalizeLocationQuery(location: string): string {
  return location.trim().toLowerCase();
}

function buildCurrentCacheKey(location: string, units: Units): string {
  return `current:${normalizeLocationQuery(location)}:${units}`;
}

function buildForecastCacheKey(location: string, days: number, units: Units): string {
  return `forecast:${normalizeLocationQuery(location)}:${days}:${units}`;
}

function withCacheMeta<T extends CurrentWeather | Forecast>(
  value: T,
  cachedAt: string,
  stale: boolean,
): T {
  if (!stale) {
    return value;
  }
  return { ...value, stale: true, cachedAt };
}

export function createWeatherTools(options: CreateWeatherToolsOptions): WeatherTools {
  const cacheTtlMs = options.cacheTtlMs ?? 600_000;
  const cacheMaxEntries = options.cacheMaxEntries ?? 500;
  const now = options.now;
  const currentCache = new TtlLruCache<CurrentWeather>({ ttlMs: cacheTtlMs, maxEntries: cacheMaxEntries, now });
  const forecastCache = new TtlLruCache<Forecast>({ ttlMs: cacheTtlMs, maxEntries: cacheMaxEntries, now });

  const getCurrentWeatherTool: ToolDefinition = {
    name: "get_current_weather",
    description: "Retorna o clima atual para uma cidade ou coordenadas (lat,lon).",
    inputSchema: toJsonSchema(currentWeatherInputSchema),
    outputSchema: toJsonSchema(currentWeatherOutputSchema),
    async handler(args: unknown): Promise<ToolResult> {
      const parsed = currentWeatherInputSchema.safeParse(args);
      if (!parsed.success) {
        return validationError(formatValidationError(parsed.error));
      }
      const units: Units = parsed.data.units ?? "metric";
      const location = parsed.data.location;
      try {
        const cached = await currentCache.getOrLoad(buildCurrentCacheKey(location, units), () =>
          options.provider.getCurrentWeather(location, units),
        );
        const weather = withCacheMeta(cached.value, cached.cachedAt, cached.stale);
        return textResult(formatCurrentWeatherText(weather), weather as unknown as Record<string, unknown>);
      } catch (error) {
        return asErrorResult(error);
      }
    },
  };

  const getForecastTool: ToolDefinition = {
    name: "get_forecast",
    description: "Retorna a previsão diária (1 a 7 dias) para uma cidade ou coordenadas (lat,lon).",
    inputSchema: toJsonSchema(forecastInputSchema),
    outputSchema: toJsonSchema(forecastOutputSchema),
    async handler(args: unknown): Promise<ToolResult> {
      const parsed = forecastInputSchema.safeParse(args);
      if (!parsed.success) {
        return validationError(formatValidationError(parsed.error));
      }
      const units: Units = parsed.data.units ?? "metric";
      const days = parsed.data.days ?? 3;
      const location = parsed.data.location;
      try {
        const cached = await forecastCache.getOrLoad(buildForecastCacheKey(location, days, units), () =>
          options.provider.getForecast(location, days, units),
        );
        const forecast = withCacheMeta(cached.value, cached.cachedAt, cached.stale);
        return textResult(formatForecastText(forecast), forecast as unknown as Record<string, unknown>);
      } catch (error) {
        return asErrorResult(error);
      }
    },
  };

  const searchLocationTool: ToolDefinition = {
    name: "search_location",
    description: "Busca localidades candidatas por nome e retorna coordenadas e timezone.",
    inputSchema: toJsonSchema(searchLocationInputSchema),
    outputSchema: toJsonSchema(searchLocationOutputSchema),
    async handler(args: unknown): Promise<ToolResult> {
      const parsed = searchLocationInputSchema.safeParse(args);
      if (!parsed.success) {
        return validationError(formatValidationError(parsed.error));
      }
      const limit = parsed.data.limit ?? 5;
      try {
        const results = await options.provider.searchLocation(parsed.data.query, limit);
        const structured = { results };
        return textResult(formatSearchLocationText(results), structured);
      } catch (error) {
        return asErrorResult(error);
      }
    },
  };

  return {
    definitions() {
      return [getCurrentWeatherTool, getForecastTool, searchLocationTool];
    },
  };
}

function formatSearchLocationText(results: Array<{ name: string; admin1?: string; country: string; latitude: number; longitude: number; timezone: string }>): string {
  if (results.length === 0) {
    return "Nenhuma localidade encontrada.";
  }
  const lines = results.map((r) => {
    const place = [r.name, r.admin1, r.country].filter(Boolean).join(", ");
    return `${place} (${r.latitude}, ${r.longitude}, ${r.timezone})`;
  });
  return `Localidades encontradas:\n${lines.join("\n")}`;
}

