import { dirname } from "node:path";
import { createInterface } from "node:readline/promises";
import { backupPath, readConfig, registerPlugin, unregisterPlugin } from "./config-file.js";
import { resolveConfigPath } from "./platform.js";

export type FileSystemDeps = {
  exists(path: string): boolean;
  readFile(path: string): string;
  writeFile(path: string, contents: string): void;
  mkdir(path: string): void;
  copyFile(from: string, to: string): void;
};

export type RunDeps = {
  env: Record<string, string | undefined>;
  platform: NodeJS.Platform;
  home: string;
  procVersion: string | null;
  isTTY: boolean;
  fileSystem: FileSystemDeps;
  probeOpenCode: () => Promise<boolean>;
};

export type RunResult = { exitCode: number; output: string[] };

const NAME = "opencode-message-timestamps";
const USAGE = "Usage: opencode-message-timestamps [install|uninstall] [--dry-run] [--yes] [--help]";
const MANUAL_SNIPPET = `{ "plugins": ["${NAME}"] }`;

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

type Parsed = { command: "install" | "uninstall"; dryRun: boolean; yes: boolean };

function parseArgs(argv: string[]): Parsed | null {
  let command: "install" | "uninstall" = "install";
  let dryRun = false;
  let yes = false;
  for (const arg of argv) {
    if (arg === "install") {
      command = "install";
    } else if (arg === "uninstall") {
      command = "uninstall";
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

export async function runCommand(argv: string[], deps: RunDeps): Promise<RunResult> {
  if (argv.includes("--help") || argv.includes("-h")) {
    return {
      exitCode: 0,
      output: [
        USAGE,
        `Plugin: ${NAME}`,
        "Default command: install",
        "Use --dry-run to preview and --yes for non-interactive use.",
      ],
    };
  }
  const configPath = resolveConfigPath(deps.env, deps.platform, deps.home);
  const parsed = parseArgs(argv);
  if (parsed === null) {
    return {
      exitCode: 1,
      output: [USAGE, ...manualFix(configPath)],
    };
  }
  try {
    const available = await deps.probeOpenCode();
    if (!available) {
      return { exitCode: 1, output: missingOpenCode(configPath) };
    }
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

    deps.fileSystem.mkdir(dirname(configPath));
    if (exists) {
      deps.fileSystem.copyFile(configPath, backupPath(configPath, new Date()));
    }
    deps.fileSystem.writeFile(configPath, JSON.stringify(result.config, null, 2) + "\n");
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
