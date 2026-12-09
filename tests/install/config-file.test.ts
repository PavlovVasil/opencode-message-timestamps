import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  readConfig,
  registerPlugin,
  unregisterPlugin,
  writeConfigFile,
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

describe("writeConfigFile", () => {
  function configDir(): string {
    const root = mkdtempSync(join(tmpdir(), "mt-write-"));
    const dir = join(root, "opencode");
    mkdirSync(dir, { recursive: true });
    return dir;
  }

  test("refuses to write through a symlinked config and leaves the victim untouched", () => {
    const dir = configDir();
    const configPath = join(dir, "cli.json");
    const victim = join(dir, "victim.json");
    const original = JSON.stringify({ theme: "victim" });
    writeFileSync(victim, original);
    symlinkSync(victim, configPath);

    expect(() => writeConfigFile(configPath, '{"plugins":[]}')).toThrow(/symbolic link/);
    expect(readFileSync(victim, "utf8")).toBe(original);
  });

  test("backs up existing bytes to a new file with a random suffix", () => {
    const dir = configDir();
    const configPath = join(dir, "cli.json");
    const original = JSON.stringify({ plugins: ["other"] });
    writeFileSync(configPath, original);

    const backup = writeConfigFile(configPath, '{"plugins":[]}');

    expect(backup).not.toBeNull();
    expect(backup?.startsWith(`${configPath}.bak-`)).toBe(true);
    expect(readFileSync(backup!, "utf8")).toBe(original);
    expect(readFileSync(configPath, "utf8")).toBe('{"plugins":[]}');
  });

  test("does not follow a planted backup symlink and retries another name", () => {
    const dir = configDir();
    const configPath = join(dir, "cli.json");
    writeFileSync(configPath, JSON.stringify({ plugins: ["other"] }));
    const victim = join(dir, "victim.txt");
    writeFileSync(victim, "victim");
    symlinkSync(victim, `${configPath}.bak-first`);
    const names = ["first", "second"];

    const backup = writeConfigFile(configPath, "{}", () => names.shift() ?? "later");

    expect(backup).toBe(`${configPath}.bak-second`);
    expect(readFileSync(victim, "utf8")).toBe("victim");
  });

  test("errors safely when every candidate backup name exists", () => {
    const dir = configDir();
    const configPath = join(dir, "cli.json");
    writeFileSync(configPath, "{}");
    const victim = join(dir, "victim.txt");
    writeFileSync(victim, "victim");
    symlinkSync(victim, `${configPath}.bak-fixed`);

    expect(() => writeConfigFile(configPath, '{"plugins":[]}', () => "fixed")).toThrow(/backup/);
    expect(readFileSync(victim, "utf8")).toBe("victim");
    expect(readFileSync(configPath, "utf8")).toBe("{}");
    expect(readdirSync(dir).filter((file) => file.includes(".bak-"))).toEqual(["cli.json.bak-fixed"]);
  });
});
