import { readFileSync } from "node:fs";
import { dirname, join, win32 } from "node:path";
import { DEFAULT_CONFIG, validateConfig } from "./config.js";
import { writeConfigFile } from "./install/config-file.js";
import { resolveConfigPath } from "./install/platform.js";
export function resolveSettingsPath(env, platform, home) {
    const cliPath = resolveConfigPath(env, platform, home);
    const path = platform === "win32" ? win32 : { dirname, join };
    return path.join(path.dirname(cliPath), "message-timestamps.json");
}
export function loadSettingsFile(path) {
    try {
        const parsed = JSON.parse(readFileSync(path, "utf8"));
        return validateConfig({ ...DEFAULT_CONFIG, ...parsed });
    }
    catch {
        return { ...DEFAULT_CONFIG };
    }
}
export function saveSettingsFile(path, config) {
    try {
        return writeConfigFile(path, JSON.stringify(config, null, 2) + "\n");
    }
    catch {
        return null;
    }
}
