import { describe, expect, it, vi } from "vitest";
import type { WeatherProvider } from "../../src/weather/provider.js";
import type { CurrentWeather, Forecast, ResolvedLocation } from "../../src/weather/types.js";
import { createWeatherServer } from "../../src/server.js";
import { startHttpTransport } from "../../src/transports/http.js";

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

function initializeRequest(id = 1): Record<string, unknown> {
  return {
    jsonrpc: "2.0",
    id,
    method: "initialize",
    params: {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "test-client", version: "1.0.0" },
    },
  };
}

async function startTestServer(
  options: { version?: string; sessionIdleTimeoutMs?: number } = {},
) {
  const version = options.version ?? "0.1.0";
  const handle = await startHttpTransport({
    host: "127.0.0.1",
    port: 0,
    version,
    createServer: () => createWeatherServer({ provider: makeProvider(), version }),
    sessionIdleTimeoutMs: options.sessionIdleTimeoutMs,
  });
  return handle;
}

describe("startHttpTransport", () => {
  it("should respond to POST /mcp initialize with Mcp-Session-Id and server info", async () => {
    const handle = await startTestServer();
    try {
      const response = await fetch(`http://127.0.0.1:${handle.port}/mcp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify(initializeRequest(1)),
      });

      expect(response.status).toBe(200);
      const sessionId = response.headers.get("mcp-session-id");
      expect(sessionId).toBeTruthy();

      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toMatchObject({
        jsonrpc: "2.0",
        id: 1,
        result: {
          serverInfo: { name: "weather-mcp", version: "0.1.0" },
          capabilities: {
            tools: expect.any(Object),
            resources: expect.any(Object),
            prompts: expect.any(Object),
          },
        },
      });
    } finally {
      await handle.close();
    }
  });

  it("should open an SSE stream for GET /mcp with a valid Mcp-Session-Id", async () => {
    const handle = await startTestServer();
    try {
      const initResponse = await fetch(`http://127.0.0.1:${handle.port}/mcp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify(initializeRequest(1)),
      });
      const sessionId = initResponse.headers.get("mcp-session-id");
      expect(sessionId).toBeTruthy();
      await initResponse.text();

      const controller = new AbortController();
      const getResponse = await fetch(`http://127.0.0.1:${handle.port}/mcp`, {
        method: "GET",
        headers: {
          accept: "text/event-stream",
          "mcp-session-id": sessionId as string,
        },
        signal: controller.signal,
      });

      expect(getResponse.status).toBe(200);
      expect(getResponse.headers.get("content-type")).toContain("text/event-stream");

      controller.abort();
      await getResponse.body?.cancel().catch(() => undefined);
    } finally {
      await handle.close();
    }
  });

  it("should close the session on DELETE /mcp and return 404 for subsequent requests", async () => {
    const handle = await startTestServer();
    try {
      const initResponse = await fetch(`http://127.0.0.1:${handle.port}/mcp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify(initializeRequest(1)),
      });
      const sessionId = initResponse.headers.get("mcp-session-id");
      expect(sessionId).toBeTruthy();
      await initResponse.text();

      const deleteResponse = await fetch(`http://127.0.0.1:${handle.port}/mcp`, {
        method: "DELETE",
        headers: {
          "mcp-session-id": sessionId as string,
        },
      });

      expect(deleteResponse.status).toBe(200);
      await deleteResponse.text().catch(() => undefined);

      const afterDelete = await fetch(`http://127.0.0.1:${handle.port}/mcp`, {
        method: "GET",
        headers: {
          accept: "text/event-stream",
          "mcp-session-id": sessionId as string,
        },
      });

      expect(afterDelete.status).toBe(404);
      await afterDelete.text().catch(() => undefined);
    } finally {
      await handle.close();
    }
  });

  it("should return health status on GET /healthz", async () => {
    const handle = await startTestServer({ version: "0.1.0" });
    try {
      const response = await fetch(`http://127.0.0.1:${handle.port}/healthz`);

      expect(response.status).toBe(200);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toMatchObject({
        status: "ok",
        version: "0.1.0",
      });
      expect(typeof body.uptimeSec).toBe("number");
      expect((body.uptimeSec as number) >= 0).toBe(true);
    } finally {
      await handle.close();
    }
  });

  it("should return 400 when GET /mcp is missing Mcp-Session-Id", async () => {
    const handle = await startTestServer();
    try {
      const response = await fetch(`http://127.0.0.1:${handle.port}/mcp`, {
        method: "GET",
        headers: { accept: "text/event-stream" },
      });

      expect(response.status).toBe(400);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toMatchObject({ error: "invalid_session" });
    } finally {
      await handle.close();
    }
  });

  it("should return 400 when DELETE /mcp is missing Mcp-Session-Id", async () => {
    const handle = await startTestServer();
    try {
      const response = await fetch(`http://127.0.0.1:${handle.port}/mcp`, {
        method: "DELETE",
      });

      expect(response.status).toBe(400);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toMatchObject({ error: "invalid_session" });
    } finally {
      await handle.close();
    }
  });

  it("should return 404 when GET /mcp uses an unknown Mcp-Session-Id", async () => {
    const handle = await startTestServer();
    try {
      const response = await fetch(`http://127.0.0.1:${handle.port}/mcp`, {
        method: "GET",
        headers: {
          accept: "text/event-stream",
          "mcp-session-id": "no-such-session",
        },
      });

      expect(response.status).toBe(404);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toMatchObject({ error: "session_not_found" });
    } finally {
      await handle.close();
    }
  });

  it("should return 413 when POST /mcp body exceeds 64 KB", async () => {
    const handle = await startTestServer();
    try {
      const oversized = "x".repeat(70 * 1024);
      const response = await fetch(`http://127.0.0.1:${handle.port}/mcp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: oversized,
      });

      expect(response.status).toBe(413);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toMatchObject({ error: "payload_too_large" });
    } finally {
      await handle.close();
    }
  });

  it("should return 405 for unsupported methods on /mcp", async () => {
    const handle = await startTestServer();
    try {
      const response = await fetch(`http://127.0.0.1:${handle.port}/mcp`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: "{}",
      });

      expect(response.status).toBe(405);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toMatchObject({ error: "method_not_allowed" });
    } finally {
      await handle.close();
    }
  });

  it("should return 415 when POST /mcp has non-json content type", async () => {
    const handle = await startTestServer();
    try {
      const response = await fetch(`http://127.0.0.1:${handle.port}/mcp`, {
        method: "POST",
        headers: {
          "content-type": "text/plain",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify(initializeRequest(1)),
      });

      expect(response.status).toBe(415);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toMatchObject({ error: "unsupported_media_type" });
    } finally {
      await handle.close();
    }
  });

  it("should expire idle sessions after the configured timeout", async () => {
    const handle = await startTestServer({ sessionIdleTimeoutMs: 50 });
    try {
      const initResponse = await fetch(`http://127.0.0.1:${handle.port}/mcp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify(initializeRequest(1)),
      });
      const sessionId = initResponse.headers.get("mcp-session-id");
      expect(sessionId).toBeTruthy();
      await initResponse.text();

      await new Promise((resolve) => setTimeout(resolve, 120));

      const afterExpiry = await fetch(`http://127.0.0.1:${handle.port}/mcp`, {
        method: "GET",
        headers: {
          accept: "text/event-stream",
          "mcp-session-id": sessionId as string,
        },
      });

      expect(afterExpiry.status).toBe(404);
      await afterExpiry.text().catch(() => undefined);
    } finally {
      await handle.close();
    }
  });

  it("should fail with a clear error when the port is already in use", async () => {
    const handle = await startTestServer();
    try {
      await expect(
        startHttpTransport({
          host: "127.0.0.1",
          port: handle.port,
          version: "0.1.0",
          createServer: () => createWeatherServer({ provider: makeProvider(), version: "0.1.0" }),
        }),
      ).rejects.toThrow(/já está em uso/i);
    } finally {
      await handle.close();
    }
  });
});
