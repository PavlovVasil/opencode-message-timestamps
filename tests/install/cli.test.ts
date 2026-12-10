import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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

  test("does not execute opencode during --dry-run", () => {
    const home = mkdtempSync(join(tmpdir(), "mt-cli-"));
    const bin = join(home, "bin");
    mkdirSync(bin, { recursive: true });
    const marker = join(home, "executed");
    const fake = join(bin, "opencode");
    writeFileSync(fake, `#!/bin/sh\necho ran > "${marker}"\necho opencode 2.5.0\n`);
    chmodSync(fake, 0o755);
    const result = runCli(["--dry-run"], home, bin);

    expect(result.exitCode).toBe(0);
    expect(existsSync(marker)).toBe(false);
  });

  test("does not execute opencode before confirmation", () => {
    const home = mkdtempSync(join(tmpdir(), "mt-cli-"));
    const bin = join(home, "bin");
    mkdirSync(bin, { recursive: true });
    const marker = join(home, "executed");
    const fake = join(bin, "opencode");
    writeFileSync(fake, `#!/bin/sh\necho ran > "${marker}"\necho opencode 2.5.0\n`);
    chmodSync(fake, 0o755);
    const result = runCli([], home, bin);

    expect(result.exitCode).toBe(1);
    expect(result.stdout.toString()).toContain("Re-run with --yes");
    expect(existsSync(marker)).toBe(false);
    expect(existsSync(join(home, ".config", "opencode", "cli.json"))).toBe(false);
  });

  test("treats non-version probe output as unavailable", () => {
    const home = mkdtempSync(join(tmpdir(), "mt-cli-"));
    const bin = join(home, "bin");
    mkdirSync(bin, { recursive: true });
    const fake = join(bin, "opencode");
    writeFileSync(fake, "#!/bin/sh\necho not-a-version\n");
    chmodSync(fake, 0o755);
    const result = runCli(["--yes"], home, bin);
    const stdout = result.stdout.toString();

    expect(result.exitCode).toBe(1);
    expect(stdout).toContain("OpenCode was not found.");
    expect(existsSync(join(home, ".config", "opencode", "cli.json"))).toBe(false);
  });

  test("installs when the probe reports a version", () => {
    const home = mkdtempSync(join(tmpdir(), "mt-cli-"));
    const bin = join(home, "bin");
    mkdirSync(bin, { recursive: true });
    const fake = join(bin, "opencode");
    writeFileSync(fake, "#!/bin/sh\necho opencode 2.5.0\n");
    chmodSync(fake, 0o755);
    const result = runCli(["--yes"], home, bin);

    expect(result.exitCode).toBe(0);
    expect(existsSync(join(home, ".config", "opencode", "cli.json"))).toBe(true);
  });

  test("--version and -v print the real package version", () => {
    const home = mkdtempSync(join(tmpdir(), "mt-cli-"));
    const emptyBin = join(home, "empty-bin");
    mkdirSync(emptyBin, { recursive: true });
    const pkg = JSON.parse(readFileSync(join(import.meta.dir, "../../package.json"), "utf8")) as { version: string };

    for (const flag of ["--version", "-v"]) {
      const result = runCli([flag], home, emptyBin);
      expect(result.exitCode).toBe(0);
      expect(result.stdout.toString().trim()).toBe(`opencode-message-timestamps ${pkg.version}`);
    }
  });
});
