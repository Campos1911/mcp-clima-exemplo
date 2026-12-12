export type Units = "metric" | "imperial";

export interface ResolvedLocation {
  name: string;
  country: string;
  admin1?: string;
  latitude: number;
  longitude: number;
  timezone: string;
  slug: string;
}

export interface CurrentWeather {
  location: ResolvedLocation;
  units: Units;
  temperature: number;
  apparentTemperature: number;
  humidity: number;
  windSpeed: number;
  windDirection: number;
  weatherCode: number;
  description: string;
  observedAt: string;
  source: "open-meteo";
  stale?: boolean;
  cachedAt?: string;
}

export interface ForecastDay {
  date: string;
  tempMin: number;
  tempMax: number;
  precipitationMm: number;
  weatherCode: number;
  description: string;
}

export interface Forecast {
  location: ResolvedLocation;
  units: Units;
  days: ForecastDay[];
  source: "open-meteo";
  stale?: boolean;
}

export interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  cachedAt: string;
}

const WEATHER_CODE_DESCRIPTIONS: Readonly<Record<number, string>> = {
  0: "Céu limpo",
  1: "Predominantemente limpo",
  2: "Parcialmente nublado",
  3: "Encoberto",
  45: "Nevoeiro",
  48: "Nevoeiro com geada",
  51: "Garoa fraca",
  53: "Garoa moderada",
  55: "Garoa intensa",
  56: "Garoa congelante fraca",
  57: "Garoa congelante intensa",
  61: "Chuva fraca",
  63: "Chuva moderada",
  65: "Chuva forte",
  66: "Chuva congelante fraca",
  67: "Chuva congelante forte",
  71: "Neve fraca",
  73: "Neve moderada",
  75: "Neve forte",
  77: "Grãos de neve",
  80: "Pancadas de chuva fracas",
  81: "Pancadas de chuva moderadas",
  82: "Pancadas de chuva fortes",
  85: "Pancadas de neve fracas",
  86: "Pancadas de neve fortes",
  95: "Tempestade",
  96: "Tempestade com granizo fraco",
  99: "Tempestade com granizo forte",
};

export function describeWeatherCode(code: number): string {
  return WEATHER_CODE_DESCRIPTIONS[code] ?? `Condição desconhecida (código ${code})`;
}
