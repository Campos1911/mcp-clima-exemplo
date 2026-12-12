#!/usr/bin/env node
import { pathToFileURL } from "node:url";
import type { Readable, Writable } from "node:stream";
import { parseConfig, ConfigError } from "./config.js";
import { createLogger } from "./log.js";
import { createWeatherServer } from "./server.js";
import { OpenMeteoWeatherProvider } from "./weather/provider.js";
import { startStdioTransport } from "./transports/stdio.js";

export interface MainOptions {
  argv?: readonly string[];
  env?: NodeJS.ProcessEnv;
  stdin?: Readable;
  stdout?: Writable;
  stderr?: Writable;
}

export async function main(options: MainOptions = {}): Promise<void> {
  const argv = options.argv ?? process.argv.slice(2);
  const env = options.env ?? process.env;
  const config = parseConfig(argv, env);
  const stderr = (options.stderr ?? process.stderr) as Writable;
  const logger = createLogger({
    transport: config.transport,
    stream: config.transport === "http" ? ((options.stdout ?? process.stdout) as Writable) : stderr,
  });

  if (config.transport === "http") {
    // TODO(T10): implementar transporte HTTP Streamable em src/transports/http.ts.
    throw new ConfigError("Transporte HTTP ainda não implementado (T10). Use --stdio.");
  }

  const provider = new OpenMeteoWeatherProvider({ timeoutMs: config.weatherTimeoutMs });
  const server = createWeatherServer({ provider });
  await startStdioTransport(server, {
    input: (options.stdin ?? process.stdin) as Readable,
    output: (options.stdout ?? process.stdout) as Writable,
  });
  logger.info("server_started", { transport: config.transport });
}

function isDirectExecution(argv: readonly string[] = process.argv): boolean {
  const entry = argv[1];
  if (!entry) {
    return false;
  }
  return import.meta.url === pathToFileURL(entry).href;
}

if (isDirectExecution()) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  });
}
