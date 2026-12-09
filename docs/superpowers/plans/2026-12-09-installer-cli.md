# Installer CLI — Plan

Date: 2026-12-09

## Goal

Ship `npx opencode-message-timestamps` as an install/uninstall command that registers the plugin in OpenCode's TUI config, with tests matching the repository's Bun style.

## Architecture

- `src/install/platform.ts` — platform detection and config path resolution.
- `src/install/config-file.ts` — parse, register, unregister, backup naming.
- `src/install/run.ts` — command orchestration with injected dependencies.
- `src/cli.ts` — thin process wrapper (bin entry).
- Docs only after the CLI is verified.

## Tech Stack

TypeScript 5, Bun tests (`bun test ./tests`), Node built-ins (`node:fs`, `node:path`, `node:os`, `node:process`). No runtime dependencies.

## Spec

[2026-12-09-installer-cli-design.md](../specs/2026-12-09-installer-cli-design.md)

## Global Constraints

- TypeScript strict; no `any`, no `var`; English comments.
- No new runtime dependencies.
- Never touch `opencode.json`; only `cli.json`.
- Always back up `cli.json` before modifying it.
- Every failure path prints the manual fix and `opencode plugin add opencode-message-timestamps`.
- WSL2 is the only tested platform; Windows paths are unit-tested only.
- Build command is `tsc -p tsconfig.json`; `rootDir: "."` and `outDir: "dist"` mean `src/cli.ts` emits to `dist/src/cli.js`.

## Review Focus

- Config path precedence and Windows `APPDATA` fallback.
- Idempotency and uninstall preserving unrelated plugins/options.
- Non-TTY, dry-run, and missing-OpenCode exit codes.
- No writes on parse failure or dry-run.

## Task 1 — Platform detection

Files:

- `src/install/platform.ts`
- `tests/install/platform.test.ts`

Interfaces:

```ts
export function detectPlatform(
  platform: NodeJS.Platform,
  procVersion: string | null,
): "windows" | "wsl" | "linux" | "macos";

export function resolveConfigPath(
  env: Record<string, string | undefined>,
  platform: NodeJS.Platform,
  home: string,
): string;
```

Tests: win32 with and without `APPDATA`; `XDG_CONFIG_HOME` set and unset; WSL `/proc/version` containing `microsoft`/`wsl`; darwin.

TDD:

1. Write failing tests for precedence and detection.
2. Run `bun test ./tests/install/platform.test.ts`; expect failure.
3. Implement both functions.
4. Run the same command; expect pass.
5. Commit `Add installer platform detection`.

## Task 2 — Config file operations

Files:

- `src/install/config-file.ts`
- `tests/install/config-file.test.ts`

Interfaces:

```ts
export function readConfig(
  path: string,
): { ok: true; config: Record<string, unknown> } | { ok: false; error: string };

export function registerPlugin(
  config: Record<string, unknown>,
  name: string,
): { changed: boolean; config: Record<string, unknown> };

export function unregisterPlugin(
  config: Record<string, unknown>,
  name: string,
): { changed: boolean; config: Record<string, unknown> };

export function backupPath(path: string, now: Date): string;
```

Tests: missing `plugins` key, non-array `plugins`, idempotent register/unregister, `{ package }` shape, unrelated entries and options preserved.

TDD:

1. Write failing tests with temp files.
2. Run `bun test ./tests/install/config-file.test.ts`; expect failure.
3. Implement.
4. Run the same command; expect pass.
5. Commit `Add installer config file operations`.

## Task 3 — Command orchestration

Files:

- `src/install/run.ts`
- `tests/install/run.test.ts`

Interfaces:

```ts
export function runCommand(
  argv: string[],
  deps: {
    env: Record<string, string | undefined>;
    platform: NodeJS.Platform;
    home: string;
    procVersion: string | null;
    isTTY: boolean;
    fileSystem: FileSystemDeps;
    probeOpenCode: () => Promise<boolean>;
  },
): Promise<{ exitCode: number; output: string[] }>;
```

`FileSystemDeps` provides `readFile`, `writeFile`, `mkdir`, `copyFile`, and `exists` with Bun-test-friendly temp-dir usage.

Tests: already registered, invalid JSON, missing OpenCode, dry-run does not write, backup created, uninstall removes only matching entries.

TDD:

1. Write failing tests using a real temp dir.
2. Run `bun test ./tests/install/run.test.ts`; expect failure.
3. Implement install, uninstall, dry-run, `--yes`, TTY/non-TTY behaviour.
4. Run the same command; expect pass.
5. Commit `Add installer command orchestration`.

## Task 4 — CLI entry point

Files:

- `src/cli.ts`
- `package.json` (`bin`)
- `tests/install/cli.test.ts` (optional smoke)

Interfaces:

```json
"bin": { "opencode-message-timestamps": "./dist/src/cli.js" }
```

`src/cli.ts` starts with `#!/usr/bin/env node`, calls `runCommand(process.argv.slice(2), realDeps)`, prints each `output` line, and exits with the returned code.

TDD:

1. Write a failing smoke test for argument parsing/output shape if practical.
2. Run `bun test ./tests/install/cli.test.ts`; expect failure.
3. Implement the wrapper and `bin`.
4. Run `bun run build`; confirm `dist/src/cli.js` exists; run `bun dist/src/cli.js --dry-run` and confirm it prints the plan with no network.
5. Commit `Add installer CLI entry point`.

## Task 5 — Documentation and release

Files:

- `README.md`
- `package.json` (version `0.4.0`)

TDD:

1. Check the documented commands against the implemented CLI.
2. Write the install section: `npx` flow, WSL2/Linux/macOS and Windows paths, manual `cli.json` snippet, `opencode plugin add opencode-message-timestamps`, and what to do when OpenCode is missing.
3. Run `bun run typecheck`, `bun test ./tests`, `bun run build`; expect 0.
4. Bump the version to `0.4.0`.
5. Commit `Document installer CLI and prepare 0.4.0`.
