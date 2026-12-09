#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { runCommand } from "./install/run.js";
import type { FileSystemDeps, RunDeps } from "./install/run.js";

const fileSystem: FileSystemDeps = {
  exists: (path) => existsSync(path),
  readFile: (path) => readFileSync(path, "utf8"),
  writeFile: (path, contents) => writeFileSync(path, contents),
  mkdir: (path) => {
    mkdirSync(path, { recursive: true });
  },
  copyFile: (from, to) => copyFileSync(from, to),
};

async function probeOpenCode(): Promise<boolean> {
  try {
    execFileSync("opencode", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return existsSync(join(homedir(), ".opencode", "bin", "opencode"));
  }
}

function readProcVersion(): string | null {
  if (process.platform !== "linux") {
    return null;
  }
  try {
    return readFileSync("/proc/version", "utf8");
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const deps: RunDeps = {
    env: process.env,
    platform: process.platform,
    home: homedir(),
    procVersion: readProcVersion(),
    isTTY: Boolean(process.stdin.isTTY),
    fileSystem,
    probeOpenCode,
  };
  const result = await runCommand(process.argv.slice(2), deps);
  for (const line of result.output) {
    process.stdout.write(line + "\n");
  }
  process.exitCode = result.exitCode;
}

void main();
