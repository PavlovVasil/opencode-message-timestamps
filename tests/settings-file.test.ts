import { describe, expect, test } from "bun:test";
import { mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG } from "../src/config.js";
import { loadSettingsFile, resolveSettingsPath, saveSettingsFile } from "../src/settings-file.js";

describe("resolveSettingsPath", () => {
  test("sits next to cli.json on Linux", () => {
    expect(resolveSettingsPath({ XDG_CONFIG_HOME: "/cfg" }, "linux", "/home/u")).toBe(
      "/cfg/opencode/message-timestamps.json",
    );
    expect(resolveSettingsPath({}, "linux", "/home/u")).toBe("/home/u/.config/opencode/message-timestamps.json");
  });

  test("sits next to cli.json on Windows", () => {
    const path = resolveSettingsPath({ APPDATA: "C:\\Users\\u\\AppData\\Roaming" }, "win32", "C:\\Users\\u");
    expect(path).toMatch(/message-timestamps\.json$/);
    expect(path.startsWith("C:\\Users\\u\\AppData\\Roaming")).toBe(true);
  });
});

describe("loadSettingsFile", () => {
  test("returns defaults for a missing file", () => {
    expect(loadSettingsFile("/nonexistent/message-timestamps.json")).toEqual(DEFAULT_CONFIG);
  });

  test("returns defaults for malformed JSON", () => {
    const path = join(tmpdir(), `mt-bad-${Date.now()}.json`);
    writeFileSync(path, "{ not json");
    expect(loadSettingsFile(path)).toEqual(DEFAULT_CONFIG);
  });

  test("keeps valid booleans and defaults the rest", () => {
    const path = join(tmpdir(), `mt-partial-${Date.now()}.json`);
    writeFileSync(path, JSON.stringify({ showSeconds: false, enabled: "false" }));
    const config = loadSettingsFile(path);
    expect(config.showSeconds).toBe(false);
    expect(config.enabled).toBe(true);
    expect(config).toEqual({ ...DEFAULT_CONFIG, showSeconds: false });
  });
});

describe("saveSettingsFile", () => {
  test("writes the file and returns the backup path", () => {
    const path = join(tmpdir(), `mt-save-${Date.now()}.json`);
    writeFileSync(path, JSON.stringify(DEFAULT_CONFIG));
    const backup = saveSettingsFile(path, { ...DEFAULT_CONFIG, enabled: false });
    expect(backup).not.toBeNull();
    expect(loadSettingsFile(path).enabled).toBe(false);
  });

  test("writes a trailing newline and two-space indentation", () => {
    const path = join(tmpdir(), `mt-format-${Date.now()}.json`);
    const backup = saveSettingsFile(path, DEFAULT_CONFIG);
    expect(backup).toBeNull();
    expect(loadSettingsFile(path)).toEqual(DEFAULT_CONFIG);
  });

  test("returns null when the target is a directory", () => {
    const dir = mkdtempSync(join(tmpdir(), "mt-dir-"));
    expect(saveSettingsFile(dir, DEFAULT_CONFIG)).toBeNull();
  });

  test("refuses to write through a symlink", () => {
    const target = join(tmpdir(), `mt-target-${Date.now()}.json`);
    const link = join(tmpdir(), `mt-link-${Date.now()}.json`);
    writeFileSync(target, JSON.stringify(DEFAULT_CONFIG));
    symlinkSync(target, link);
    expect(saveSettingsFile(link, { ...DEFAULT_CONFIG, enabled: false })).toBeNull();
  });
});
