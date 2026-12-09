# Installer CLI — Design

Date: 2026-12-09

## Intent

`npm i opencode-message-timestamps` only downloads the package; nothing registers the plugin. Add a small installer CLI plus documentation so users have a working path on every platform.

## Verified host facts

- OpenCode v2.5.0.
- TUI plugin config path:
  - WSL/Linux/macOS: `~/.config/opencode/cli.json` (`XDG_CONFIG_HOME` respected).
  - Windows: `%APPDATA%\opencode\cli.json`.
- `plugins` accepts a bare npm package name or `{ package, options? }`. The host installs a bare name itself from npm.
- The host exposes WSL detection.
- OpenCode also ships `opencode plugin add <package>`, which writes the same config.

## Behaviour

Commands:

- `npx opencode-message-timestamps` — install (default).
- `npx opencode-message-timestamps uninstall`.
- Flags: `--dry-run`, `--yes`.

Platform detection:

- `process.platform`.
- WSL: `/proc/version` contains `microsoft` or `wsl`.

Config path precedence:

1. Windows: `%APPDATA%\opencode\cli.json`; if `APPDATA` is absent, `<home>/AppData/Roaming/opencode\cli.json`.
2. WSL/Linux/macOS: `$XDG_CONFIG_HOME/opencode/cli.json`; otherwise `<home>/.config/opencode/cli.json`.

OpenCode presence probe:

1. `opencode --version` on `PATH`.
2. `~/.opencode/bin/opencode`.
3. If absent: print official install instructions (`curl -fsSL https://opencode.ai/install | bash`, `npm i -g opencode-ai`) plus the manual `cli.json` snippet, exit 1.

Config handling:

- Missing `cli.json`: create `{ "plugins": ["opencode-message-timestamps"] }`.
- Existing but unparsable: exit 1, no write.
- Always write `cli.json.bak-YYYYMMDD-HHmmss` before modifying.
- Entry written as the bare string `"opencode-message-timestamps"`.
- Idempotent: already present means exit 0 with no write.
- Uninstall removes only matching entries (string equal or `{ package }` equal) and leaves all other keys untouched.

Interaction:

- TTY: ask `Add plugin to <path>? [y/N]`.
- Non-TTY without `--yes`: print the plan and exit 1.
- `--dry-run`: print the plan, exit 0.

Failures always print the exact manual fix (config path plus snippet) and the documented alternative `opencode plugin add opencode-message-timestamps`.

## Non-goals / anti-goals

- No npm postinstall hook.
- No silent global writes.
- No new runtime dependencies.
- No automatic `opencode` installation.
- No touching `opencode.json` (server-side plugins).

## Constraints

- TypeScript, no `any`, no `var`, English comments.
- Tests run with `bun test ./tests`.
- WSL2 is the only tested platform; Windows path logic is unit-tested only.
