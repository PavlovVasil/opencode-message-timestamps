import { describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function cliEnv(home: string, path: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== "PATH" && key !== "HOME" && key !== "XDG_CONFIG_HOME") {
      env[key] = value;
    }
  }
  env.HOME = home;
  env.XDG_CONFIG_HOME = join(home, ".config");
  env.PATH = path;
  return env;
}

function runCli(args: string[], home: string, path: string) {
  return Bun.spawnSync([process.execPath, "src/cli.ts", ...args], {
    env: cliEnv(home, path),
    stdout: "pipe",
    stderr: "pipe",
  });
}

describe("cli", () => {
  test("missing OpenCode exits 1 with manual instructions", () => {
    const home = mkdtempSync(join(tmpdir(), "mt-cli-"));
    const emptyBin = join(home, "empty-bin");
    mkdirSync(emptyBin, { recursive: true });
    const result = runCli(["--dry-run"], home, emptyBin);
    const stdout = result.stdout.toString();

    expect(result.exitCode).toBe(1);
    expect(stdout).toContain("curl -fsSL https://opencode.ai/install | bash");
    expect(stdout).toContain("opencode plugin add opencode-message-timestamps");
  });

  test("dry-run with a fake opencode prints the plan", () => {
    const home = mkdtempSync(join(tmpdir(), "mt-cli-"));
    const bin = join(home, "bin");
    mkdirSync(bin, { recursive: true });
    const fake = join(bin, "opencode");
    writeFileSync(fake, "#!/bin/sh\necho opencode 2.5.0\n");
    chmodSync(fake, 0o755);
    const result = runCli(["--dry-run"], home, bin);
    const stdout = result.stdout.toString();

    expect(result.exitCode).toBe(0);
    expect(stdout).toContain(join(home, ".config", "opencode", "cli.json"));
  });
});
