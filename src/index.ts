#!/usr/bin/env node
import { pathToFileURL } from "node:url";
import { parseConfig, ConfigError } from "./config.js";
import { createLogger } from "./log.js";
import { createWeatherServer, WEATHER_SERVER_VERSION } from "./server.js";
import { OpenMeteoWeatherProvider } from "./weather/provider.js";
import { startHttpTransport, type HttpTransportHandle } from "./transports/http.js";

export interface MainOptions {
  argv?: readonly string[];
  env?: NodeJS.ProcessEnv;
}

export async function main(options: MainOptions = {}): Promise<HttpTransportHandle | void> {
  const argv = options.argv ?? process.argv.slice(2);
  const env = options.env ?? process.env;
  const config = parseConfig(argv, env);
  const logger = createLogger({ transport: config.transport });

  if (config.transport === "stdio") {
    throw new ConfigError("Transporte stdio não implementado neste branch (T9). Use --http.");
  }

  const provider = new OpenMeteoWeatherProvider({ timeoutMs: config.weatherTimeoutMs });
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
