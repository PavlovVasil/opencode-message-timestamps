import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  backupPath,
  readConfig,
  registerPlugin,
  unregisterPlugin,
} from "../../src/install/config-file.js";

const NAME = "opencode-message-timestamps";

describe("readConfig", () => {
  test("reads a JSON object", () => {
    const dir = mkdtempSync(join(tmpdir(), "mt-config-"));
    const path = join(dir, "cli.json");
    writeFileSync(path, '{ "plugins": ["other"] }');
    expect(readConfig(path)).toEqual({ ok: true, config: { plugins: ["other"] } });
  });

  test("reports invalid JSON", () => {
    const dir = mkdtempSync(join(tmpdir(), "mt-config-"));
    const path = join(dir, "cli.json");
    writeFileSync(path, "{ not json");
    const result = readConfig(path);
    expect(result.ok).toBe(false);
  });

  test("rejects non-object roots", () => {
    const dir = mkdtempSync(join(tmpdir(), "mt-config-"));
    const path = join(dir, "cli.json");
    writeFileSync(path, "[]");
    expect(readConfig(path).ok).toBe(false);
  });
});

describe("registerPlugin", () => {
  test("adds a missing plugins key", () => {
    const result = registerPlugin({}, NAME);
    expect(result).toEqual({ changed: true, config: { plugins: [NAME] } });
  });

  test("leaves a non-array plugins value untouched", () => {
    const config = { plugins: "nope", theme: "monokai" };
    const result = registerPlugin(config, NAME);
    expect(result.changed).toBe(false);
    expect(result.config).toEqual(config);
  });

  test("is idempotent for a string entry", () => {
    const config = { plugins: [NAME] };
    const result = registerPlugin(config, NAME);
    expect(result.changed).toBe(false);
    expect(result.config).toEqual(config);
  });

  test("is idempotent for a package object entry", () => {
    const config = { plugins: [{ package: NAME, options: { enabled: true } }] };
    expect(registerPlugin(config, NAME).changed).toBe(false);
  });

  test("preserves unrelated entries and keys", () => {
    const result = registerPlugin({ theme: "monokai", plugins: ["other"] }, NAME);
    expect(result.changed).toBe(true);
    expect(result.config).toEqual({ theme: "monokai", plugins: ["other", NAME] });
  });
});

describe("unregisterPlugin", () => {
  test("removes string and package entries only", () => {
    const config = {
      theme: "monokai",
      plugins: ["keep", NAME, { package: NAME }, { package: "other", options: {} }],
    };
    const result = unregisterPlugin(config, NAME);
    expect(result.changed).toBe(true);
    expect(result.config).toEqual({
      theme: "monokai",
      plugins: ["keep", { package: "other", options: {} }],
    });
  });

  test("is idempotent when the plugin is absent", () => {
    const config = { plugins: ["other"] };
    const result = unregisterPlugin(config, NAME);
    expect(result.changed).toBe(false);
    expect(result.config).toEqual(config);
  });

  test("leaves a non-array plugins value untouched", () => {
    const config = { plugins: {} };
    expect(unregisterPlugin(config, NAME)).toEqual({ changed: false, config });
  });
});

describe("backupPath", () => {
  test("appends a UTC timestamp", () => {
    const now = new Date(Date.UTC(2026, 11, 9, 13, 5, 7));
    expect(backupPath("/tmp/cli.json", now)).toBe("/tmp/cli.json.bak-20261209-130507");
  });
});
