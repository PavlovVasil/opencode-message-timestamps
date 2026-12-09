import { readFileSync } from "node:fs";

export type ReadConfigResult =
  | { ok: true; config: Record<string, unknown> }
  | { ok: false; error: string };

function isEntry(value: unknown, name: string): boolean {
  if (typeof value === "string") {
    return value === name;
  }
  if (typeof value === "object" && value !== null) {
    return (value as Record<string, unknown>).package === name;
  }
  return false;
}

export function readConfig(path: string): ReadConfigResult {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { ok: false, error: "config root must be a JSON object" };
    }
    return { ok: true, config: parsed as Record<string, unknown> };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export function registerPlugin(
  config: Record<string, unknown>,
  name: string,
): { changed: boolean; config: Record<string, unknown> } {
  const plugins = config.plugins;
  if (plugins === undefined) {
    return { changed: true, config: { ...config, plugins: [name] } };
  }
  if (!Array.isArray(plugins)) {
    return { changed: false, config };
  }
  if (plugins.some((entry) => isEntry(entry, name))) {
    return { changed: false, config };
  }
  return { changed: true, config: { ...config, plugins: [...plugins, name] } };
}

export function unregisterPlugin(
  config: Record<string, unknown>,
  name: string,
): { changed: boolean; config: Record<string, unknown> } {
  const plugins = config.plugins;
  if (!Array.isArray(plugins)) {
    return { changed: false, config };
  }
  const next = plugins.filter((entry) => !isEntry(entry, name));
  if (next.length === plugins.length) {
    return { changed: false, config };
  }
  return { changed: true, config: { ...config, plugins: next } };
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function backupPath(path: string, now: Date): string {
  const stamp =
    `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}` +
    `-${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`;
  return `${path}.bak-${stamp}`;
}
