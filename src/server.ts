import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { WeatherProvider } from "./weather/provider.js";
import {
  createWeatherTools,
  currentWeatherInputSchema,
  currentWeatherOutputSchema,
  forecastInputSchema,
  forecastOutputSchema,
  searchLocationInputSchema,
  searchLocationOutputSchema,
} from "./handlers/tools.js";
import { createWeatherResources } from "./handlers/resources.js";
import {
  getWeatherReportPrompt,
  weatherReportPromptDefinition,
} from "./handlers/prompts.js";

export interface CreateWeatherServerOptions {
  provider: WeatherProvider;
  version?: string;
  cacheTtlMs?: number;
  cacheMaxEntries?: number;
  now?: () => number;
}

export const WEATHER_SERVER_NAME = "weather-mcp";
export const WEATHER_SERVER_VERSION = "0.1.0";

export function createWeatherServer(options: CreateWeatherServerOptions): McpServer {
  const version = options.version ?? WEATHER_SERVER_VERSION;
  const server = new McpServer({
    name: WEATHER_SERVER_NAME,
    version,
  });

  const tools = createWeatherTools({
    provider: options.provider,
    cacheTtlMs: options.cacheTtlMs,
    cacheMaxEntries: options.cacheMaxEntries,
    now: options.now,
  });

  registerTools(server, tools.definitions());

  const resources = createWeatherResources({
    provider: options.provider,
    cacheTtlMs: options.cacheTtlMs,
    cacheMaxEntries: options.cacheMaxEntries,
    now: options.now,
  });

  registerResources(server, resources);

  registerPrompts(server);

  return server;
}

function registerTools(
  server: McpServer,
  definitions: ReturnType<ReturnType<typeof createWeatherTools>["definitions"]>,
): void {
  for (const tool of definitions) {
    if (tool.name === "get_current_weather") {
      server.registerTool(
        tool.name,
        {
          description: tool.description,
          inputSchema: currentWeatherInputSchema.shape,
          outputSchema: currentWeatherOutputSchema.shape,
        },
        async (args) => toToolCallResult(await tool.handler(args)),
      );
      continue;
    }

    if (tool.name === "get_forecast") {
      server.registerTool(
        tool.name,
        {
          description: tool.description,
          inputSchema: forecastInputSchema.shape,
          outputSchema: forecastOutputSchema.shape,
        },
        async (args) => toToolCallResult(await tool.handler(args)),
      );
      continue;
    }

    if (tool.name === "search_location") {
      server.registerTool(
        tool.name,
        {
          description: tool.description,
          inputSchema: searchLocationInputSchema.shape,
          outputSchema: searchLocationOutputSchema.shape,
        },
        async (args) => toToolCallResult(await tool.handler(args)),
      );
      continue;
    }
  }
}

function toToolCallResult(result: {
  content: Array<{ type: "text"; text: string }>;
  structuredContent: Record<string, unknown>;
  isError?: boolean;
}): {
  content: Array<{ type: "text"; text: string }>;
  structuredContent: Record<string, unknown>;
  isError?: boolean;
} {
  return {
    content: result.content.map((item) => ({ type: "text" as const, text: item.text })),
    structuredContent: result.structuredContent,
    ...(result.isError === true ? { isError: true } : {}),
  };
}

function registerResources(
  server: McpServer,
  resources: ReturnType<typeof createWeatherResources>,
): void {
  for (const template of resources.templates()) {
    server.registerResource(
      template.name,
      new ResourceTemplate(template.uriTemplate, { list: undefined }),
      {
        description: template.description,
        mimeType: template.mimeType,
      },
      async (uri) => {
        const result = await resources.read(uri.href);
        return {
          contents: result.contents.map((content) => ({
            uri: content.uri,
            mimeType: content.mimeType,
            text: content.text,
          })),
        };
      },
    );
  }
}

function registerPrompts(server: McpServer): void {
  server.registerPrompt(
    weatherReportPromptDefinition.name,
    {
      description: weatherReportPromptDefinition.description,
      argsSchema: {
        location: z.string(),
        audience: z.enum(["leigo", "agronomo", "viajante"]).optional(),
        language: z.enum(["pt-BR", "en"]).optional(),
      },
    },
    async (args) => {
      const result = getWeatherReportPrompt(args);
      return {
        description: result.description,
        messages: result.messages.map((message) => ({
          role: "user" as const,
          content: {
            type: "text" as const,
            text: message.content.text,
          },
        })),
      };
    },
  );
}
