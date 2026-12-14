import { afterEach, describe, expect, it, vi } from "vitest";
import { PassThrough } from "node:stream";
import { main } from "../src/index.js";

interface JsonRpcMessage {
  jsonrpc?: string;
  id?: number | string;
  result?: unknown;
  error?: unknown;
}

async function waitForJsonRpcResponse(
  output: PassThrough,
  id: number,
  timeoutMs = 2000,
): Promise<JsonRpcMessage> {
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
    };

    const onError = (error: Error): void => {
      output.off("data", onData);
      output.off("error", onError);
      reject(error);
    };

    output.on("data", onData);
    output.on("error", onError);
    setTimeout(() => {
      output.off("data", onData);
      output.off("error", onError);
      reject(new Error(`Timeout waiting for JSON-RPC response id=${id}. Buffer: ${buffer}`));
    }, timeoutMs);
  });
}

describe("main", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("should start stdio transport by default and respond to initialize", async () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const stderr = new PassThrough();

    await main({
      argv: [],
      env: {},
      stdin,
      stdout,
      stderr,
    });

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
    stdin.write(`${JSON.stringify(request)}\n`);

    const response = await waitForJsonRpcResponse(stdout, 1);

    expect(response.error).toBeUndefined();
    expect(response.result).toMatchObject({
      serverInfo: { name: "weather-mcp", version: "0.1.0" },
      capabilities: {
        tools: expect.any(Object),
        resources: expect.any(Object),
        prompts: expect.any(Object),
      },
    });

    stdin.end();
    stdin.destroy();
    stdout.end();
    stdout.destroy();
  });

  it("should start stdio transport when --stdio flag is explicit", async () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const stderr = new PassThrough();

    await main({
      argv: ["--stdio"],
      env: {},
      stdin,
      stdout,
      stderr,
    });

    const request = {
      jsonrpc: "2.0",
      id: 2,
      method: "initialize",
      params: {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "test-client", version: "1.0.0" },
      },
    };
    stdin.write(`${JSON.stringify(request)}\n`);

    const response = await waitForJsonRpcResponse(stdout, 2);

    expect(response.error).toBeUndefined();
    expect(response.result).toMatchObject({
      serverInfo: { name: "weather-mcp", version: "0.1.0" },
    });

    stdin.end();
    stdin.destroy();
    stdout.end();
    stdout.destroy();
  });

  it("should serve tools from offline fixtures and never call fetch when --offline-fixtures is passed", async () => {
    const fetchMock = vi.fn(() => {
      throw new Error("network should not be used in offline mode");
    });
    vi.stubGlobal("fetch", fetchMock);

    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const stderr = new PassThrough();

    try {
      await main({
        argv: ["--offline-fixtures"],
        env: {},
        stdin,
        stdout,
        stderr,
      });

      stdin.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          id: 3,
          method: "initialize",
          params: {
            protocolVersion: "2024-11-05",
            capabilities: {},
            clientInfo: { name: "test-client", version: "1.0.0" },
          },
        })}\n`,
      );
      await waitForJsonRpcResponse(stdout, 3);

      stdin.write(
        `${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`,
      );
      stdin.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: {
            name: "get_current_weather",
            arguments: { location: "São Paulo" },
          },
        })}\n`,
      );

      const response = await waitForJsonRpcResponse(stdout, 4, 5000);

      expect(response.error).toBeUndefined();
      expect(response.result).toMatchObject({
        content: [
          {
            type: "text",
            text: expect.stringContaining("São Paulo"),
          },
        ],
        structuredContent: {
          location: {
            name: "São Paulo",
            country: "Brazil",
            latitude: -23.5505,
            longitude: -46.6333,
          },
          units: "metric",
          temperature: 24.3,
          weatherCode: 2,
          source: "open-meteo",
        },
      });
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      stdin.end();
      stdin.destroy();
      stdout.end();
      stdout.destroy();
    }
  });
});
