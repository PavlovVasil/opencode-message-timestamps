import { readFileSync } from "node:fs";
import { dirname, join, win32 } from "node:path";
import { DEFAULT_CONFIG, validateConfig } from "./config.js";
import type { Config } from "./config.js";
import { writeConfigFile } from "./install/config-file.js";
import { resolveConfigPath } from "./install/platform.js";

export function resolveSettingsPath(
  env: Record<string, string | undefined>,
  platform: string,
  home: string,
): string {
  const cliPath = resolveConfigPath(env, platform as NodeJS.Platform, home);
  const path = platform === "win32" ? win32 : { dirname, join };
  return path.join(path.dirname(cliPath), "message-timestamps.json");
}

export function loadSettingsFile(path: string): Config {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    return validateConfig({ ...DEFAULT_CONFIG, ...(parsed as Record<string, unknown>) });
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveSettingsFile(path: string, config: Config): string | null {
  try {
    return writeConfigFile(path, JSON.stringify(config, null, 2) + "\n");
  } catch {
    return null;
  }
}
