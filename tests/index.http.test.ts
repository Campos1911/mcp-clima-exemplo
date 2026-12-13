import { createServer } from "node:net";
import { describe, expect, it } from "vitest";
import { main } from "../src/index.js";

async function getFreePort(): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close(() => reject(new Error("Could not determine free port")));
        return;
      }
      const port = address.port;
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(port);
      });
    });
  });
}

describe("main (http)", () => {
  it("should start HTTP transport when --http is passed and respond to POST /mcp", async () => {
    const port = await getFreePort();
    const handle = await main({
      argv: ["--http", "--port", String(port), "--host", "127.0.0.1"],
      env: {},
    });

    expect(handle).toBeDefined();
    if (!handle || typeof handle === "undefined" || !("port" in handle)) {
      throw new Error("Expected HTTP handle from main()");
    }

    try {
      const response = await fetch(`http://127.0.0.1:${handle.port}/mcp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2024-11-05",
            capabilities: {},
            clientInfo: { name: "test-client", version: "1.0.0" },
          },
        }),
      });

      expect(response.status).toBe(200);
      expect(response.headers.get("mcp-session-id")).toBeTruthy();
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toMatchObject({
        jsonrpc: "2.0",
        id: 1,
        result: {
          serverInfo: { name: "weather-mcp" },
        },
      });
    } finally {
      await handle.close();
    }
  });
});
