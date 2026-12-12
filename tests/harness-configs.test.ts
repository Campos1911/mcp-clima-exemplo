import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function readJson(relativePath: string): unknown {
  const absolutePath = resolve(process.cwd(), relativePath);
  return JSON.parse(readFileSync(absolutePath, "utf-8")) as unknown;
}

describe("harness MCP config examples", () => {
  it("should provide a Claude Desktop config with a stdio weather server entry", () => {
    const config = readJson("examples/claude_desktop_config.json") as {
      mcpServers?: Record<string, { command?: string; args?: string[] }>;
    };

    expect(config.mcpServers?.weather).toBeDefined();
    expect(config.mcpServers?.weather?.command).toBe("node");
    expect(config.mcpServers?.weather?.args).toContain("--stdio");
    expect(
      config.mcpServers?.weather?.args?.some((arg) => arg.endsWith("dist/index.js")),
    ).toBe(true);
  });

  it("should provide a VS Code MCP config with a stdio weather server entry", () => {
    const config = readJson(".vscode/mcp.json") as {
      servers?: Record<string, { command?: string; args?: string[] }>;
    };

    expect(config.servers?.weather).toBeDefined();
    expect(config.servers?.weather?.command).toBe("node");
    expect(config.servers?.weather?.args).toContain("--stdio");
    expect(
      config.servers?.weather?.args?.some((arg) => arg.endsWith("dist/index.js")),
    ).toBe(true);
  });

  it("should provide a Cursor MCP config with a stdio weather server entry", () => {
    const config = readJson(".cursor/mcp.json") as {
      mcpServers?: Record<string, { command?: string; args?: string[] }>;
    };

    expect(config.mcpServers?.weather).toBeDefined();
    expect(config.mcpServers?.weather?.command).toBe("node");
    expect(config.mcpServers?.weather?.args).toContain("--stdio");
    expect(
      config.mcpServers?.weather?.args?.some((arg) => arg.endsWith("dist/index.js")),
    ).toBe(true);
  });
});
