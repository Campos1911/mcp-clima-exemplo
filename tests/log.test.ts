import { Writable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { createLogger } from "../src/log.js";

function captureStream() {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(String(chunk));
      callback();
    },
  });
  return { stream, chunks };
}

describe("createLogger", () => {
  it("should write one parseable JSON line containing level and event per call", () => {
    const { stream, chunks } = captureStream();
    const logger = createLogger({ stream });

    logger.info("server_started");

    const output = chunks.join("");
    expect(output).not.toBe("");
    const entry = JSON.parse(output.trim()) as Record<string, unknown>;
    expect(entry.level).toBe("info");
    expect(entry.event).toBe("server_started");
  });

  it("should include an ISO timestamp and structured fields such as durationMs", () => {
    const { stream, chunks } = captureStream();
    const logger = createLogger({
      stream,
      now: () => new Date("2026-12-12T10:00:00.000Z"),
    });

    logger.info("tool_call", { durationMs: 42, sessionId: "s1" });

    const entry = JSON.parse(chunks.join("").trim()) as Record<string, unknown>;
    expect(entry).toEqual({
      ts: "2026-12-12T10:00:00.000Z",
      durationMs: 42,
      sessionId: "s1",
      level: "info",
      event: "tool_call",
    });
  });

  it("should write to stderr in stdio mode and stdout in http mode by default", () => {
    const stderr = vi
      .spyOn(process.stderr, "write")
      .mockImplementation(() => true);
    const stdout = vi
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);

    createLogger({ transport: "stdio" }).info("started");
    expect(stderr).toHaveBeenCalledTimes(1);
    expect(stdout).not.toHaveBeenCalled();

    createLogger({ transport: "http" }).info("started");
    expect(stdout).toHaveBeenCalledTimes(1);
    expect(stderr).toHaveBeenCalledTimes(1);

    stderr.mockRestore();
    stdout.mockRestore();
  });
});
