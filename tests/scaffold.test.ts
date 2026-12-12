import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

interface PackageJson {
  type?: string;
  engines?: { node?: string };
  scripts?: Record<string, string>;
}

const packageJson = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as PackageJson;

describe("project scaffold", () => {
  it("should run the test harness", () => {
    expect(true).toBe(true);
  });

  it("should use ES modules when package.json is loaded", () => {
    expect(packageJson.type).toBe("module");
  });

  it("should require Node.js >= 20 when engines are declared", () => {
    expect(packageJson.engines?.node).toBe(">=20");
  });

  it("should expose build, test and dev scripts", () => {
    expect(packageJson.scripts?.build).toBe("tsc");
    expect(packageJson.scripts?.test).toBe("vitest run");
    expect(packageJson.scripts?.dev).toBe("tsc --watch");
  });
});
