import { describe, expect, it } from "vitest";
import { ConfigError, parseConfig } from "../src/config.js";

describe("parseConfig", () => {
  it("should default to stdio on 127.0.0.1:3000 with a 5000ms weather timeout when no flags or env are provided", () => {
    const config = parseConfig([], {});

    expect(config).toEqual({
      transport: "stdio",
      host: "127.0.0.1",
      port: 3000,
      offlineFixtures: false,
      weatherTimeoutMs: 5000,
    });
  });

  it("should select the transport from --stdio and --http flags", () => {
    expect(parseConfig(["--http"], {}).transport).toBe("http");
    expect(parseConfig(["--stdio"], {}).transport).toBe("stdio");
  });

  it("should resolve the port from --port, then PORT, then the 3000 default", () => {
    expect(parseConfig(["--http", "--port", "4000"], {}).port).toBe(4000);
    expect(parseConfig(["--http"], { PORT: "4100" }).port).toBe(4100);
    expect(parseConfig(["--http", "--port", "4000"], { PORT: "4100" }).port).toBe(4000);
    expect(parseConfig(["--http"], {}).port).toBe(3000);
  });

  it("should throw a ConfigError naming the source when the port is invalid", () => {
    for (const invalid of ["0", "70000", "abc", "80.5", ""]) {
      expect(() => parseConfig(["--port", invalid], {})).toThrow(ConfigError);
      expect(() => parseConfig(["--port", invalid], {})).toThrow(/--port/);
    }
    expect(() => parseConfig(["--port"], {})).toThrow(/Missing value for --port/);
    expect(() => parseConfig([], { PORT: "abc" })).toThrow(/PORT/);
  });

  it("should bind 127.0.0.1 by default and accept an explicit --host", () => {
    expect(parseConfig([], {}).host).toBe("127.0.0.1");
    expect(parseConfig(["--http", "--host", "0.0.0.0"], {}).host).toBe("0.0.0.0");
    expect(() => parseConfig(["--host"], {})).toThrow(/Missing value for --host/);
  });

  it("should enable offline fixtures only when --offline-fixtures is present", () => {
    expect(parseConfig([], {}).offlineFixtures).toBe(false);
    expect(parseConfig(["--offline-fixtures"], {}).offlineFixtures).toBe(true);
  });

  it("should default the weather timeout to 5000ms and read WEATHER_TIMEOUT_MS", () => {
    expect(parseConfig([], {}).weatherTimeoutMs).toBe(5000);
    expect(parseConfig([], { WEATHER_TIMEOUT_MS: "1200" }).weatherTimeoutMs).toBe(1200);
  });

  it("should throw a ConfigError when WEATHER_TIMEOUT_MS is invalid", () => {
    for (const invalid of ["0", "-1", "abc", "1.5", ""]) {
      expect(() => parseConfig([], { WEATHER_TIMEOUT_MS: invalid })).toThrow(ConfigError);
      expect(() => parseConfig([], { WEATHER_TIMEOUT_MS: invalid })).toThrow(/WEATHER_TIMEOUT_MS/);
    }
  });

  it("should reject unknown flags with a clear ConfigError", () => {
    expect(() => parseConfig(["--nope"], {})).toThrow(ConfigError);
    expect(() => parseConfig(["--nope"], {})).toThrow(/--nope/);
  });

  it("should reject --stdio combined with --http as mutually exclusive", () => {
    expect(() => parseConfig(["--stdio", "--http"], {})).toThrow(ConfigError);
    expect(() => parseConfig(["--stdio", "--http"], {})).toThrow(/mutually exclusive/);
  });
});
