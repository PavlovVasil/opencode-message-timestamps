import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runCommand } from "../../src/install/run.js";
import type { FetchLike, FileSystemDeps, RunDeps } from "../../src/install/run.js";

const NAME = "opencode-message-timestamps";

const fileSystem: FileSystemDeps = {
  exists: (path) => existsSync(path),
  readFile: (path) => readFileSync(path, "utf8"),
  mkdir: (path) => {
    mkdirSync(path, { recursive: true });
  },
};

function setup(): { deps: RunDeps; root: string; configPath: string } {
  const root = mkdtempSync(join(tmpdir(), "mt-run-"));
  const home = join(root, "home");
  const configHome = join(home, ".config");
  const configPath = join(configHome, "opencode", "cli.json");
  return {
    root,
    configPath,
    deps: {
      env: { XDG_CONFIG_HOME: configHome },
      platform: "linux",
      home,
      procVersion: null,
      isTTY: false,
      fileSystem,
      probeOpenCode: async () => true,
      fetch: async () => {
        throw new Error("network disabled in tests");
      },
    },
  };
}

function installPlugin(deps: RunDeps): RunDeps {
  return { ...deps, probeOpenCode: async () => true };
}

function registry(version: string): FetchLike {
  return async () => ({ ok: true, status: 200, json: async () => ({ version }) });
}

describe("runCommand version and update", () => {
  test("--version and -v print the package version", async () => {
    const { deps } = setup();
    for (const flag of ["--version", "-v"]) {
      const result = await runCommand([flag], { ...deps, version: "0.5.1" });
      expect(result.exitCode).toBe(0);
      expect(result.output).toEqual(["opencode-message-timestamps 0.5.1"]);
    }
  });

  test("update reports a newer release with the follow-up lines", async () => {
    const { deps } = setup();
    const result = await runCommand(["update"], { ...deps, version: "0.5.1", fetch: registry("0.6.0") });

    expect(result.exitCode).toBe(0);
    expect(result.output).toEqual([
      "Update available: 0.5.1 → 0.6.0",
      "Run: bunx opencode-message-timestamps@latest",
      "Restart OpenCode fully to load the new version.",
    ]);
  });

  test("update reports up to date", async () => {
    const { deps } = setup();
    const result = await runCommand(["update"], { ...deps, version: "0.5.1", fetch: registry("0.5.1") });

    expect(result.exitCode).toBe(0);
    expect(result.output).toEqual(["Up to date: 0.5.1"]);
  });

  test("update never claims an update for older or unparsable remote versions", async () => {
    const { deps } = setup();
    for (const remote of ["0.4.0", "next", "0.5"]) {
      const result = await runCommand(["update"], { ...deps, version: "0.5.1", fetch: registry(remote) });
      expect(result.exitCode).toBe(0);
      expect(result.output.join("\n")).not.toContain("Update available");
      expect(result.output.join("\n")).toContain(remote);
    }
  });

  test("update says the versions cannot be compared when one side is unparsable", async () => {
    const { deps } = setup();
    for (const remote of ["next", "0.5"]) {
      const result = await runCommand(["update"], { ...deps, version: "0.5.1", fetch: registry(remote) });
      expect(result.exitCode).toBe(0);
      expect(result.output).toEqual([`Cannot compare registry latest ${remote} with local 0.5.1.`]);
    }
    const unparsableLocal = await runCommand(["update"], { ...deps, version: "dev", fetch: registry("0.6.0") });
    expect(unparsableLocal.exitCode).toBe(0);
    expect(unparsableLocal.output).toEqual(["Cannot compare registry latest 0.6.0 with local dev."]);
  });

  test("update keeps the not-newer wording for a parsable older remote", async () => {
    const { deps } = setup();
    const result = await runCommand(["update"], { ...deps, version: "0.5.1", fetch: registry("0.4.0") });

    expect(result.exitCode).toBe(0);
    expect(result.output).toEqual(["Registry latest is 0.4.0, which is not newer than 0.5.1."]);
  });

  test("unknown local version fails both --version and update with one line", async () => {
    const { deps } = setup();
    for (const argv of [["--version"], ["-v"], ["update"]]) {
      const result = await runCommand(argv, deps);
      expect(result.exitCode).toBe(1);
      expect(result.output).toEqual(["Cannot read the local package version."]);
    }
  });

  test("update maps fetch, HTTP and JSON failures to one line, exit 1", async () => {
    const { deps } = setup();
    const cases: FetchLike[] = [
      async () => {
        throw new Error("boom");
      },
      async () => ({ ok: false, status: 500, json: async () => ({}) }),
      async () => ({ ok: true, status: 200, json: async () => ({}) }),
      async () => ({ ok: true, status: 200, json: async () => null }),
    ];
    for (const fetchImpl of cases) {
      const result = await runCommand(["update"], { ...deps, version: "0.5.1", fetch: fetchImpl });
      expect(result.exitCode).toBe(1);
      expect(result.output).toHaveLength(1);
      expect(result.output[0]).toContain("Update check failed");
    }
  });

  test("update skips the config and OpenCode probing", async () => {
    const { deps, configPath } = setup();
    let probes = 0;
    const result = await runCommand(["update"], {
      ...deps,
      version: "0.5.1",
      fetch: registry("0.6.0"),
      probeOpenCode: async () => {
        probes += 1;
        return false;
      },
    });

    expect(result.exitCode).toBe(0);
    expect(probes).toBe(0);
    expect(existsSync(configPath)).toBe(false);
  });
});

describe("runCommand install", () => {
  test("creates cli.json with the bare plugin name", async () => {
    const { deps, configPath } = setup();
    const result = await runCommand(["--yes"], deps);

    expect(result.exitCode).toBe(0);
    expect(existsSync(configPath)).toBe(true);
    const config = JSON.parse(readFileSync(configPath, "utf8"));
    expect(config.plugins).toEqual([NAME]);
  });

  test("reports invalid JSON and does not write", async () => {
    const { deps, configPath } = setup();
    mkdirSync(dirname(configPath), { recursive: true });
    writeFileSync(configPath, "{ not json");
    const result = await runCommand(["--yes"], deps);

    expect(result.exitCode).toBe(1);
    expect(result.output.join("\n")).toContain(configPath);
    expect(result.output.join("\n")).toContain(`opencode plugin add ${NAME}`);
    expect(readFileSync(configPath, "utf8")).toBe("{ not json");
  });

  test("fails when OpenCode is missing and prints manual instructions", async () => {
    const { deps, configPath } = setup();
    const result = await runCommand(["--yes"], { ...deps, probeOpenCode: async () => false });

    expect(result.exitCode).toBe(1);
    const output = result.output.join("\n");
    expect(output).toContain("curl -fsSL https://opencode.ai/install | bash");
    expect(output).toContain("npm i -g opencode-ai");
    expect(output).toContain(`opencode plugin add ${NAME}`);
    expect(existsSync(configPath)).toBe(false);
  });

  test("dry-run prints the plan and writes nothing", async () => {
    const { deps, configPath } = setup();
    const result = await runCommand(["--dry-run"], deps);

    expect(result.exitCode).toBe(0);
    expect(result.output.join("\n")).toContain(configPath);
    expect(result.output.join("\n")).toContain(NAME);
    expect(existsSync(configPath)).toBe(false);
  });

  test("reports already registered without rewriting or backing up", async () => {
    const { deps, configPath } = setup();
    mkdirSync(dirname(configPath), { recursive: true });
    const original = JSON.stringify({ plugins: ["other", NAME] }, null, 2);
    writeFileSync(configPath, original);
    const result = await runCommand(["--yes"], deps);

    expect(result.exitCode).toBe(0);
    expect(result.output.join("\n")).toContain("already registered");
    expect(readFileSync(configPath, "utf8")).toBe(original);
    expect(readdirSync(dirname(configPath)).some((file) => file.includes(".bak-"))).toBe(false);
  });

  test("backs up before modifying an existing config", async () => {
    const { deps, configPath } = setup();
    mkdirSync(dirname(configPath), { recursive: true });
    const original = JSON.stringify({ plugins: ["other"] }, null, 2);
    writeFileSync(configPath, original);
    const result = await runCommand(["--yes"], deps);

    expect(result.exitCode).toBe(0);
    const backups = readdirSync(dirname(configPath)).filter((file) => file.includes(".bak-"));
    expect(backups).toHaveLength(1);
    expect(readFileSync(configPath, "utf8")).toContain(NAME);
  });

  test("non-TTY without --yes prints the plan and exits 1", async () => {
    const { deps, configPath } = setup();
    const result = await runCommand([], deps);

    expect(result.exitCode).toBe(1);
    expect(result.output.join("\n")).toContain(configPath);
    expect(existsSync(configPath)).toBe(false);
  });

  test("does not probe before confirmation", async () => {
    const { deps, configPath } = setup();
    let calls = 0;
    const result = await runCommand([], {
      ...deps,
      probeOpenCode: async () => {
        calls += 1;
        return true;
      },
    });

    expect(result.exitCode).toBe(1);
    expect(calls).toBe(0);
    expect(existsSync(configPath)).toBe(false);
  });

  test("does not execute the probe during --dry-run", async () => {
    const { deps } = setup();
    const modes: boolean[] = [];
    const result = await runCommand(["--dry-run"], {
      ...deps,
      probeOpenCode: async (execute) => {
        modes.push(execute);
        return true;
      },
    });

    expect(result.exitCode).toBe(0);
    expect(modes).toEqual([false]);
  });

  test("refuses to write through a symlinked config and keeps the victim intact", async () => {
    const { deps, configPath } = setup();
    mkdirSync(dirname(configPath), { recursive: true });
    const victim = join(dirname(configPath), "victim.json");
    const original = JSON.stringify({ theme: "victim" });
    writeFileSync(victim, original);
    symlinkSync(victim, configPath);

    const result = await runCommand(["--yes"], deps);

    expect(result.exitCode).toBe(1);
    expect(result.output.join("\n")).toContain("symbolic link");
    expect(readFileSync(victim, "utf8")).toBe(original);
  });
});

describe("runCommand uninstall", () => {
  test("removes only matching entries and keeps others", async () => {
    const { deps, configPath } = setup();
    mkdirSync(dirname(configPath), { recursive: true });
    writeFileSync(
      configPath,
      JSON.stringify({
        theme: "monokai",
        plugins: ["keep", NAME, { package: NAME }, { package: "other", options: {} }],
      }),
    );
    const result = await runCommand(["uninstall", "--yes"], deps);

    expect(result.exitCode).toBe(0);
    const config = JSON.parse(readFileSync(configPath, "utf8"));
    expect(config.theme).toBe("monokai");
    expect(config.plugins).toEqual(["keep", { package: "other", options: {} }]);
    const backups = readdirSync(dirname(configPath)).filter((file) => file.includes(".bak-"));
    expect(backups).toHaveLength(1);
  });
  test("--help exits zero with usage text", async () => {
    const { deps } = setup();
    const result = await runCommand(["--help"], { ...deps, probeOpenCode: async () => false });

    expect(result.exitCode).toBe(0);
    const output = result.output.join("\n");
    expect(output).toContain("Usage:");
    expect(output).toContain("--dry-run");
    expect(output).toContain("update");
    expect(output).toContain("--version");
  });

  test("--help never writes the config", async () => {
    const { deps, configPath } = setup();
    const result = await runCommand(["--help"], { ...deps, probeOpenCode: async () => false });

    expect(result.exitCode).toBe(0);
    expect(existsSync(configPath)).toBe(false);
  });
});
