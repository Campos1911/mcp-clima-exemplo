import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Readable, Writable } from "node:stream";

export interface StdioTransportStreams {
  input: Readable;
  output: Writable;
}

export async function startStdioTransport(
  server: McpServer,
  streams?: StdioTransportStreams,
): Promise<StdioServerTransport> {
  const transport = streams
    ? new StdioServerTransport(streams.input, streams.output)
    : new StdioServerTransport();
  await server.connect(transport);
  return transport;
}
