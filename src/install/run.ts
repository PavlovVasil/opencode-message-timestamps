import { dirname } from "node:path";
import { createInterface } from "node:readline/promises";
import { readConfig, registerPlugin, unregisterPlugin, writeConfigFile } from "./config-file.js";
import { resolveConfigPath } from "./platform.js";

export type FileSystemDeps = {
  exists(path: string): boolean;
  readFile(path: string): string;
  mkdir(path: string): void;
};

export type RunDeps = {
  env: Record<string, string | undefined>;
  platform: NodeJS.Platform;
  home: string;
  procVersion: string | null;
  isTTY: boolean;
  fileSystem: FileSystemDeps;
  probeOpenCode(execute: boolean): Promise<boolean>;
  version?: string;
  fetch?: FetchLike;
};

export type RegistryResponse = { ok: boolean; status: number; json(): Promise<unknown> };

export type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<RegistryResponse>;

export type RunResult = { exitCode: number; output: string[] };

const NAME = "opencode-message-timestamps";
const USAGE =
  "Usage: opencode-message-timestamps [install|uninstall|update] [--dry-run] [--yes] [--version] [--help]";
const MANUAL_SNIPPET = `{ "plugins": ["${NAME}"] }`;
const REGISTRY_URL = `https://registry.npmjs.org/${NAME}/latest`;
const FETCH_TIMEOUT_MS = 5000;
const UNKNOWN_LOCAL_VERSION = "Cannot read the local package version.";

function manualFix(configPath: string): string[] {
  return [
    `Manually add "${NAME}" to the "plugins" array in ${configPath}:`,
    MANUAL_SNIPPET,
    `Or run: opencode plugin add ${NAME}`,
  ];
}

function missingOpenCode(configPath: string): string[] {
  return [
    "OpenCode was not found.",
    "Install it with one of:",
    "  curl -fsSL https://opencode.ai/install | bash",
    "  npm i -g opencode-ai",
    ...manualFix(configPath),
  ];
}

function planLines(action: "install" | "uninstall", configPath: string): string[] {
  return [`Config: ${configPath}`, `Action: ${action} ${NAME}`];
}

type Parsed = { command: "install" | "uninstall" | "update"; dryRun: boolean; yes: boolean };

function parseArgs(argv: string[]): Parsed | null {
  let command: "install" | "uninstall" | "update" = "install";
  let dryRun = false;
  let yes = false;
  for (const arg of argv) {
    if (arg === "install") {
      command = "install";
    } else if (arg === "uninstall") {
      command = "uninstall";
    } else if (arg === "update") {
      command = "update";
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--yes") {
      yes = true;
    } else {
      return null;
    }
  }
  return { command, dryRun, yes };
}

async function confirm(promptText: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(promptText);
    return /^y/i.test(answer.trim());
  } finally {
    rl.close();
  }
}

type ParsedVersion = [number, number, number];

function parseVersion(value: string): ParsedVersion | null {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value.trim());
  return match === null ? null : [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareVersions(left: ParsedVersion, right: ParsedVersion): number {
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) {
      return left[index] - right[index];
    }
  }
  return 0;
}

function payloadVersion(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null) {
    return null;
  }
  const value = (payload as { version?: unknown }).version;
  return typeof value === "string" ? value : null;
}

async function runUpdate(deps: RunDeps): Promise<RunResult> {
  const local = deps.version;
  if (local === undefined) {
    return { exitCode: 1, output: [UNKNOWN_LOCAL_VERSION] };
  }
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  let remote: string;
  try {
    const response = await fetchImpl(REGISTRY_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!response.ok) {
      return { exitCode: 1, output: [`Update check failed: registry returned HTTP ${response.status}.`] };
    }
    const version = payloadVersion(await response.json());
    if (version === null) {
      return { exitCode: 1, output: ["Update check failed: registry response has no version."] };
    }
    remote = version;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { exitCode: 1, output: [`Update check failed: ${message}`] };
  }
  const localVersion = parseVersion(local);
  const remoteVersion = parseVersion(remote);
  if (localVersion !== null && remoteVersion !== null) {
    const order = compareVersions(remoteVersion, localVersion);
    if (order === 0) {
      return { exitCode: 0, output: [`Up to date: ${local}`] };
    }
    if (order > 0) {
      return {
        exitCode: 0,
        output: [
          `Update available: ${local} → ${remote}`,
          `Run: bunx ${NAME}@latest`,
          "Restart OpenCode fully to load the new version.",
        ],
      };
    }
    return { exitCode: 0, output: [`Registry latest is ${remote}, which is not newer than ${local}.`] };
  }
  return { exitCode: 0, output: [`Cannot compare registry latest ${remote} with local ${local}.`] };
}

export async function runCommand(argv: string[], deps: RunDeps): Promise<RunResult> {
  if (argv.includes("--help") || argv.includes("-h")) {
    return {
      exitCode: 0,
      output: [
        USAGE,
        `Plugin: ${NAME}`,
        "Default command: install",
        "Use --dry-run to preview and --yes for non-interactive use.",
        "Use update to check the registry for a newer release.",
      ],
    };
  }
  if (argv.includes("--version") || argv.includes("-v")) {
    if (deps.version === undefined) {
      return { exitCode: 1, output: [UNKNOWN_LOCAL_VERSION] };
    }
    return { exitCode: 0, output: [`${NAME} ${deps.version}`] };
  }
  const parsed = parseArgs(argv);
  const configPath = resolveConfigPath(deps.env, deps.platform, deps.home);
  if (parsed === null) {
    return {
      exitCode: 1,
      output: [USAGE, ...manualFix(configPath)],
    };
  }
  if (parsed.command === "update") {
    return runUpdate(deps);
  }
  try {
    const exists = deps.fileSystem.exists(configPath);
    let config: Record<string, unknown> = {};
    if (exists) {
      const read = readConfig(configPath);
      if (!read.ok) {
        return {
          exitCode: 1,
          output: [`Cannot parse ${configPath}: ${read.error}`, ...manualFix(configPath)],
        };
      }
      config = read.config;
      if (config.plugins !== undefined && !Array.isArray(config.plugins)) {
        return {
          exitCode: 1,
          output: [`"plugins" in ${configPath} is not an array.`, ...manualFix(configPath)],
        };
      }
    }

    const result =
      parsed.command === "install" ? registerPlugin(config, NAME) : unregisterPlugin(config, NAME);
    if (!result.changed) {
      const message =
        parsed.command === "install"
          ? `Plugin already registered in ${configPath}.`
          : `Plugin is not registered in ${configPath}.`;
      return { exitCode: 0, output: [message] };
    }

    const plan = planLines(parsed.command, configPath);
    if (parsed.dryRun) {
      if (!(await deps.probeOpenCode(false))) {
        return { exitCode: 1, output: missingOpenCode(configPath) };
      }
      return { exitCode: 0, output: plan };
    }
    if (!parsed.yes) {
      if (!deps.isTTY) {
        return { exitCode: 1, output: [...plan, "Re-run with --yes to apply."] };
      }
      const question =
        parsed.command === "install"
          ? `Add plugin to ${configPath}? [y/N] `
          : `Remove plugin from ${configPath}? [y/N] `;
      const approved = await confirm(question);
      if (!approved) {
        return { exitCode: 1, output: ["Cancelled."] };
      }
    }

    if (!(await deps.probeOpenCode(true))) {
      return { exitCode: 1, output: missingOpenCode(configPath) };
    }
    deps.fileSystem.mkdir(dirname(configPath));
    writeConfigFile(configPath, JSON.stringify(result.config, null, 2) + "\n");
    return {
      exitCode: 0,
      output: [
        parsed.command === "install"
          ? `Added ${NAME} to ${configPath}.`
          : `Removed ${NAME} from ${configPath}.`,
      ],
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { exitCode: 1, output: [`Installer failed: ${message}`, ...manualFix(configPath)] };
  }
}
