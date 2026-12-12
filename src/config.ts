export type TransportKind = "stdio" | "http";

export interface AppConfig {
  transport: TransportKind;
  host: string;
  port: number;
  offlineFixtures: boolean;
  weatherTimeoutMs: number;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

const BOOLEAN_FLAGS = new Set(["--stdio", "--http", "--offline-fixtures"]);
const VALUE_FLAGS = new Set(["--port", "--host"]);

export function parseConfig(
  argv: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): AppConfig {
  validateFlags(argv);
  if (argv.includes("--stdio") && argv.includes("--http")) {
    throw new ConfigError("Flags --stdio and --http are mutually exclusive.");
  }

  const portFlag = readFlagValue(argv, "--port");
  const port =
    portFlag !== undefined
      ? parsePort(portFlag, "--port")
      : env.PORT !== undefined
        ? parsePort(env.PORT, "PORT")
        : 3000;

  return {
    transport: argv.includes("--http") ? "http" : "stdio",
    host: readFlagValue(argv, "--host") ?? "127.0.0.1",
    port,
    offlineFixtures: argv.includes("--offline-fixtures"),
    weatherTimeoutMs:
      env.WEATHER_TIMEOUT_MS !== undefined
        ? parseInteger(
            env.WEATHER_TIMEOUT_MS,
            "WEATHER_TIMEOUT_MS",
            "a positive integer (milliseconds)",
            1,
            Number.MAX_SAFE_INTEGER,
          )
        : 5000,
  };
}

function validateFlags(argv: readonly string[]): void {
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (BOOLEAN_FLAGS.has(arg)) {
      continue;
    }
    if (VALUE_FLAGS.has(arg)) {
      index += 1;
      continue;
    }
    throw new ConfigError(
      `Unknown flag "${arg}". Supported flags: --stdio, --http, --port <n>, --host <host>, --offline-fixtures.`,
    );
  }
}

function readFlagValue(argv: readonly string[], flag: string): string | undefined {
  const index = argv.indexOf(flag);
  if (index < 0) {
    return undefined;
  }
  const value = argv[index + 1];
  if (value === undefined || value.startsWith("--")) {
    throw new ConfigError(`Missing value for ${flag}.`);
  }
  return value;
}

function parsePort(value: string, source: string): number {
  return parseInteger(value, source, "an integer between 1 and 65535", 1, 65_535);
}

function parseInteger(
  value: string,
  source: string,
  expectation: string,
  min: number,
  max: number,
): number {
  const parsed = /^\d+$/.test(value) ? Number(value) : Number.NaN;
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new ConfigError(
      `Invalid ${source} value "${value}": expected ${expectation}.`,
    );
  }
  return parsed;
}
