import { describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { WeatherProvider } from "../src/weather/provider.js";
import type { CurrentWeather, Forecast, ResolvedLocation } from "../src/weather/types.js";
import { createWeatherServer } from "../src/server.js";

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

async function connectServer(provider: WeatherProvider = makeProvider()) {
  const server = createWeatherServer({ provider, version: "0.1.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "1.0.0" });

  await server.connect(serverTransport);
  await client.connect(clientTransport);

  return { server, client, clientTransport, serverTransport };
}

describe("createWeatherServer", () => {
  it("should announce tools, resources and prompts capabilities with weather-mcp serverInfo on initialize", async () => {
    const { client, server } = await connectServer();

    const serverVersion = client.getServerVersion();
    const capabilities = client.getServerCapabilities();

    expect(serverVersion).toEqual({ name: "weather-mcp", version: "0.1.0" });
    expect(capabilities?.tools).toBeDefined();
    expect(capabilities?.resources).toBeDefined();
    expect(capabilities?.prompts).toBeDefined();

    await client.close();
    await server.close();
  });

  it("should list the 3 weather tools when tools/list is requested", async () => {
    const { client, server } = await connectServer();

    const result = await client.listTools();

    expect(result.tools.map((tool) => tool.name).sort()).toEqual([
      "get_current_weather",
      "get_forecast",
      "search_location",
    ]);
    const current = result.tools.find((tool) => tool.name === "get_current_weather");
    expect(current?.inputSchema.type).toBe("object");

    await client.close();
    await server.close();
  });

  it("should list the current weather resource template when resources/templates/list is requested", async () => {
    const { client, server } = await connectServer();

    const result = await client.listResourceTemplates();

    expect(result.resourceTemplates).toEqual([
      expect.objectContaining({
        uriTemplate: "weather://current/{slug}",
        name: "current-weather",
        mimeType: "application/json",
      }),
    ]);

    await client.close();
    await server.close();
  });

  it("should list the weather_report prompt when prompts/list is requested", async () => {
    const { client, server } = await connectServer();

    const result = await client.listPrompts();

    expect(result.prompts).toEqual([
      expect.objectContaining({
        name: "weather_report",
      }),
    ]);

    await client.close();
    await server.close();
  });

  it("should return current weather content when get_current_weather tool is called", async () => {
    const provider = makeProvider();
    const { client, server } = await connectServer(provider);

    const result = await client.callTool({
      name: "get_current_weather",
      arguments: { location: "São Paulo" },
    });

    expect(result.isError).toBeFalsy();
    expect(result.content).toEqual([
      expect.objectContaining({
        type: "text",
        text: expect.stringContaining("São Paulo"),
      }),
    ]);
    expect(result.structuredContent).toMatchObject({
      location: expect.objectContaining({ name: "São Paulo" }),
      temperature: 24.3,
      source: "open-meteo",
    });

    await client.close();
    await server.close();
  });

  it("should return json snapshot when weather://current/{slug} resource is read", async () => {
    const provider = makeProvider();
    const { client, server } = await connectServer(provider);

    const result = await client.readResource({ uri: "weather://current/sao-paulo" });

    expect(result.contents).toHaveLength(1);
    expect(result.contents[0]).toMatchObject({
      uri: "weather://current/sao-paulo",
      mimeType: "application/json",
    });
    const payload = JSON.parse(String(result.contents[0].text));
    expect(payload).toMatchObject({
      location: expect.objectContaining({ name: "São Paulo" }),
      temperature: 24.3,
    });

    await client.close();
    await server.close();
  });

  it("should return a user prompt message when weather_report prompt is requested", async () => {
    const { client, server } = await connectServer();

    const result = await client.getPrompt({
      name: "weather_report",
      arguments: { location: "Recife", audience: "viajante", language: "pt-BR" },
    });

    expect(result.description).toContain("Recife");
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]).toMatchObject({
      role: "user",
      content: {
        type: "text",
        text: expect.stringContaining("Recife"),
      },
    });
    expect((result.messages[0].content as { text: string }).text.toLowerCase()).toContain("resumo");

    await client.close();
    await server.close();
  });
});
