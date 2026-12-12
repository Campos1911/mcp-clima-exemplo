import type { TransportKind } from "./config.js";

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface Logger {
  debug(event: string, fields?: Record<string, unknown>): void;
  info(event: string, fields?: Record<string, unknown>): void;
  warn(event: string, fields?: Record<string, unknown>): void;
  error(event: string, fields?: Record<string, unknown>): void;
}

export interface CreateLoggerOptions {
  transport?: TransportKind;
  stream?: NodeJS.WritableStream;
  now?: () => Date;
}

export function createLogger(options: CreateLoggerOptions = {}): Logger {
  const stream =
    options.stream ??
    (options.transport === "http" ? process.stdout : process.stderr);
  const now = options.now ?? (() => new Date());

  const write = (
    level: LogLevel,
    event: string,
    fields?: Record<string, unknown>,
  ): void => {
    const entry = { ts: now().toISOString(), ...fields, level, event };
    stream.write(`${JSON.stringify(entry)}\n`);
  };

  const emit =
    (level: LogLevel) =>
    (event: string, fields?: Record<string, unknown>): void => {
      write(level, event, fields);
    };

  return {
    debug: emit("debug"),
    info: emit("info"),
    warn: emit("warn"),
    error: emit("error"),
  };
}
