#!/usr/bin/env node
import { pathToFileURL } from "node:url";
import type { Readable, Writable } from "node:stream";
import { parseConfig, ConfigError } from "./config.js";
import { createLogger } from "./log.js";
import { createWeatherServer, WEATHER_SERVER_VERSION } from "./server.js";
import { createWeatherProvider } from "./weather/provider.js";
import { startStdioTransport } from "./transports/stdio.js";
import { startHttpTransport, type HttpTransportHandle } from "./transports/http.js";

export interface MainOptions {
  argv?: readonly string[];
  env?: NodeJS.ProcessEnv;
  stdin?: Readable;
  stdout?: Writable;
  stderr?: Writable;
}

export async function main(options: MainOptions = {}): Promise<HttpTransportHandle | void> {
  const argv = options.argv ?? process.argv.slice(2);
  const env = options.env ?? process.env;
  const config = parseConfig(argv, env);
  const stderr = (options.stderr ?? process.stderr) as Writable;
  const logger = createLogger({
    transport: config.transport,
    stream: config.transport === "http" ? ((options.stdout ?? process.stdout) as Writable) : stderr,
  });

  const provider = createWeatherProvider({
    offlineFixtures: config.offlineFixtures,
    weatherTimeoutMs: config.weatherTimeoutMs,
  });

  if (config.transport === "http") {
    const handle = await startHttpTransport({
      host: config.host,
      port: config.port,
      version: WEATHER_SERVER_VERSION,
      createServer: () => createWeatherServer({ provider }),
      logger,
    });

    logger.info("server_started", {
      transport: "http",
      host: config.host,
      port: handle.port,
    });

    return handle;
  }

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
