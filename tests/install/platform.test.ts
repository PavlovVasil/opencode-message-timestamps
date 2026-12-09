import { describe, expect, test } from "bun:test";
import { detectPlatform, resolveConfigPath } from "../../src/install/platform.js";

describe("detectPlatform", () => {
  test("detects windows", () => {
    expect(detectPlatform("win32", null)).toBe("windows");
  });

  test("detects wsl from a Microsoft proc version", () => {
    expect(detectPlatform("linux", "Linux version 5.15.0-microsoft-standard-WSL2")).toBe("wsl");
  });

  test("detects wsl from a wsl marker", () => {
    expect(detectPlatform("linux", "Linux version 5.15.0-wsl2")).toBe("wsl");
  });

  test("detects macos", () => {
    expect(detectPlatform("darwin", null)).toBe("macos");
  });

  test("defaults to linux", () => {
    expect(detectPlatform("linux", "Linux version 6.1.0")).toBe("linux");
  });
});

describe("resolveConfigPath", () => {
  test("uses APPDATA on windows", () => {
    expect(
      resolveConfigPath({ APPDATA: "C:\\Users\\me\\AppData\\Roaming" }, "win32", "C:\\Users\\me"),
    ).toBe("C:\\Users\\me\\AppData\\Roaming\\opencode\\cli.json");
  });

  test("falls back to home AppData on windows without APPDATA", () => {
    expect(resolveConfigPath({}, "win32", "C:\\Users\\me")).toBe(
      "C:\\Users\\me\\AppData\\Roaming\\opencode\\cli.json",
    );
  });

  test("respects XDG_CONFIG_HOME", () => {
    expect(
      resolveConfigPath({ XDG_CONFIG_HOME: "/tmp/config-home" }, "linux", "/home/me"),
    ).toBe("/tmp/config-home/opencode/cli.json");
  });

  test("uses ~/.config without XDG_CONFIG_HOME", () => {
    expect(resolveConfigPath({}, "linux", "/home/me")).toBe("/home/me/.config/opencode/cli.json");
  });

  test("uses ~/.config on macos without XDG_CONFIG_HOME", () => {
    expect(resolveConfigPath({}, "darwin", "/Users/me")).toBe("/Users/me/.config/opencode/cli.json");
  });
});
