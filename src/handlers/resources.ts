import { TtlLruCache } from "../weather/cache.js";
import type { WeatherProvider } from "../weather/provider.js";
import { WeatherProviderError } from "../weather/provider.js";
import type { CurrentWeather, ResolvedLocation } from "../weather/types.js";

export interface ResourceTemplateDefinition {
  uriTemplate: string;
  name: string;
  description: string;
  mimeType: string;
}

export interface ResourceContent {
  uri: string;
  mimeType: string;
  text: string;
}

export interface ResourceReadResult {
  contents: ResourceContent[];
}

export interface WeatherResources {
  templates(): ResourceTemplateDefinition[];
  read(uri: string): Promise<ResourceReadResult>;
}

export interface CreateWeatherResourcesOptions {
  provider: WeatherProvider;
  cacheTtlMs?: number;
  cacheMaxEntries?: number;
  now?: () => number;
}

export class ResourceReadError extends Error {
  readonly code: number;

  constructor(code: number, message: string) {
    super(message);
    this.name = "ResourceReadError";
    this.code = code;
  }
}

const CURRENT_WEATHER_TEMPLATE: ResourceTemplateDefinition = {
  uriTemplate: "weather://current/{slug}",
  name: "current-weather",
  description: "Clima atual para uma localidade identificada pelo slug.",
  mimeType: "application/json",
};

const CURRENT_WEATHER_URI_PREFIX = "weather://current/";
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SLUG_LOOKUP_LIMIT = 10;

function parseSlugFromUri(uri: string): string {
  if (!uri.startsWith(CURRENT_WEATHER_URI_PREFIX)) {
    throw new ResourceReadError(-32602, `URI de resource inválida: ${uri}`);
  }
  const slug = uri.slice(CURRENT_WEATHER_URI_PREFIX.length);
  if (!slug || !SLUG_PATTERN.test(slug)) {
    throw new ResourceReadError(-32602, `Slug inválido: ${slug || "(vazio)"}`);
  }
  return slug;
}

async function resolveLocationFromSlug(
  provider: WeatherProvider,
  slug: string,
): Promise<ResolvedLocation> {
  const words = slug.split("-");
  for (let wordCount = words.length; wordCount >= 1; wordCount -= 1) {
    const query = words.slice(0, wordCount).join(" ");
    let candidates: ResolvedLocation[];
    try {
      candidates = await provider.searchLocation(query, SLUG_LOOKUP_LIMIT);
    } catch (error) {
      if (error instanceof WeatherProviderError && error.code === "LOCATION_NOT_FOUND") {
        continue;
      }
      throw error;
    }
    const exact = candidates.find((candidate) => candidate.slug === slug);
    if (exact) {
      return exact;
    }
    const alias = candidates.find((candidate) => candidate.slug.startsWith(`${slug}-`));
    if (alias) {
      return alias;
    }
  }
  throw new ResourceReadError(-32602, `Slug inválido ou inexistente: ${slug}`);
}

function coordsQuery(location: ResolvedLocation): string {
  return `${location.latitude},${location.longitude}`;
}

function withCacheMeta(
  value: CurrentWeather,
  cachedAt: string,
  stale: boolean,
): CurrentWeather {
  if (!stale) {
    return value;
  }
  return { ...value, stale: true, cachedAt };
}

export function createWeatherResources(
  options: CreateWeatherResourcesOptions,
): WeatherResources {
  const cacheTtlMs = options.cacheTtlMs ?? 600_000;
  const cacheMaxEntries = options.cacheMaxEntries ?? 500;
  const cache = new TtlLruCache<CurrentWeather>({
    ttlMs: cacheTtlMs,
    maxEntries: cacheMaxEntries,
    now: options.now,
  });

  return {
    templates() {
      return [CURRENT_WEATHER_TEMPLATE];
    },
    async read(uri: string): Promise<ResourceReadResult> {
      const slug = parseSlugFromUri(uri);
      try {
        const cached = await cache.getOrLoad(`resource:current:${slug}:metric`, async () => {
          const location = await resolveLocationFromSlug(options.provider, slug);
          const weather = await options.provider.getCurrentWeather(
            coordsQuery(location),
            "metric",
          );
          return { ...weather, location };
        });
        const weather = withCacheMeta(cached.value, cached.cachedAt, cached.stale);
        return {
          contents: [
            {
              uri,
              mimeType: "application/json",
              text: JSON.stringify(weather),
            },
          ],
        };
      } catch (error) {
        if (error instanceof WeatherProviderError && error.code === "LOCATION_NOT_FOUND") {
          throw new ResourceReadError(-32602, `Slug inválido ou inexistente: ${slug}`);
        }
        if (error instanceof ResourceReadError) {
          throw error;
        }
        throw error;
      }
    },
  };
}
