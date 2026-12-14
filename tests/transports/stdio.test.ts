import { describe, expect, it, vi } from "vitest";
import { PassThrough } from "node:stream";
import type { WeatherProvider } from "../../src/weather/provider.js";
import type { CurrentWeather, Forecast, ResolvedLocation } from "../../src/weather/types.js";
import { createWeatherServer } from "../../src/server.js";
import { startStdioTransport } from "../../src/transports/stdio.js";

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

interface JsonRpcMessage {
  jsonrpc?: string;
  id?: number | string;
  method?: string;
  result?: unknown;
  error?: unknown;
}

async function waitForJsonRpcResponse(
  output: PassThrough,
  id: number,
  timeoutMs = 2000,
): Promise<JsonRpcMessage> {
  const startedAt = Date.now();
  let buffer = "";

  return await new Promise<JsonRpcMessage>((resolve, reject) => {
    const onData = (chunk: Buffer | string): void => {
      buffer += chunk.toString();
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) {
          continue;
        }
        const message = JSON.parse(trimmed) as JsonRpcMessage;
        if (message.id === id) {
          output.off("data", onData);
          output.off("error", onError);
          resolve(message);
          return;
        }
      }
      if (Date.now() - startedAt > timeoutMs) {
        output.off("data", onData);
        output.off("error", onError);
        reject(new Error(`Timeout waiting for JSON-RPC response id=${id}. Buffer: ${buffer}`));
      }
    };

    const onError = (error: Error): void => {
      output.off("data", onData);
      output.off("error", onError);
      reject(error);
    };

    output.on("data", onData);
    output.on("error", onError);
  });
}

describe("startStdioTransport", () => {
  it("should respond to initialize over stdio streams with weather-mcp server info and capabilities", async () => {
    const server = createWeatherServer({ provider: makeProvider(), version: "0.1.0" });
    const input = new PassThrough();
    const output = new PassThrough();

    await startStdioTransport(server, { input, output });

    const request = {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "test-client", version: "1.0.0" },
      },
    };
    input.write(`${JSON.stringify(request)}\n`);

    const response = await waitForJsonRpcResponse(output, 1);

    expect(response.error).toBeUndefined();
    expect(response.result).toMatchObject({
      serverInfo: { name: "weather-mcp", version: "0.1.0" },
      capabilities: {
        tools: expect.any(Object),
        resources: expect.any(Object),
        prompts: expect.any(Object),
      },
    });

    await server.close();
  });
});
