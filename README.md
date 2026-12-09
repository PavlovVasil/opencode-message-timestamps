# OpenCode Message Timestamps

Shows a timestamp line above each user message (from `time.created`) and appends a completion timestamp to the assistant footer (from `time.completed`) after the existing model, duration and tokens-per-second metadata, separated by ` · `.

## Status

Pre-1.0: this plugin relies on OpenCode's internal render tree, so it may break on host upgrades.

## Behaviour

- The assistant timestamp appears only when `time.completed` exists. Nothing is shown during streaming, and interrupted responses without `completed` show no timestamp.
- Timezone and locale come from the system through `Intl`.
- Today shows time only (`HH:mm`, or `HH:mm:ss` with `showSeconds`). Other days prefix the date components in locale order, followed by the time (for example `15.06.2026 09:30:45` for `ro-RO` and `06.15.2026 09:30:45` for `en-US`).
- The stamp is a single short line with the full formatted timestamp.
- The stamp colour is derived from the target text leaf's own `fg`: RGB channels are scaled by 0.85 and alpha is kept, giving a dimmer variant of the theme colour. When no usable `fg` exists, a fixed grey (`150, 150, 150`) is used.
- Duplicates are suppressed by a shared dedupe store keyed by session and message, plus a message-list signature and per-leaf WeakSets. This keeps exactly one stamp per position even though the host loads the plugin module twice. The same message id in two different sessions is stamped once per session.

## Toggle

`/timestamp` (also listed in the command palette as "Toggle message timestamps") switches stamps on or off. The state is persisted in the host plugin storage, so it survives restarts. Turning it off removes all stamps immediately; turning it on restores exactly one stamp per position. Cleanup is idempotent.

## Install

Run the installer:

```sh
npx opencode-message-timestamps
```

It writes the plugin entry to OpenCode's TUI config:

- WSL2/Linux/macOS: `$XDG_CONFIG_HOME/opencode/cli.json`, or `~/.config/opencode/cli.json` when `XDG_CONFIG_HOME` is unset.
- Windows: `%APPDATA%\opencode\cli.json`.

On a TTY it asks for confirmation; non-interactive runs need `--yes`. Use `--dry-run` to print the plan without writing. The command is idempotent and creates a `cli.json.bak-YYYYMMDD-HHmmss` backup before modifying an existing file.

Remove the plugin with:

```sh
npx opencode-message-timestamps uninstall
```

If OpenCode is not installed, the installer prints the official installation commands and exits 1:

```sh
curl -fsSL https://opencode.ai/install | bash
npm i -g opencode-ai
```

Alternatively, let OpenCode register the package itself:

```sh
opencode plugin add opencode-message-timestamps
```

Or add the bare package name manually to the `plugins` array:

```json
{
  "plugins": ["opencode-message-timestamps"]
}
```

Optional plugin options arrive as `context.options` (defaults shown):

```json
{
  "enabled": true,
  "userMessages": true,
  "assistantMessages": true,
  "showDate": true,
  "showSeconds": true
}
```

Unknown keys are ignored, and malformed values fall back to the defaults. The `/timestamp` toggle is persisted separately; both it and `enabled` must be on for stamps to appear.

## Tested platforms

Tested: WSL2 only.

Untested: native Windows, macOS, non-WSL Linux, SSH sessions, containers, and the GUI/desktop client.

## Non-invasive

Only the on/off toggle value is persisted in the host plugin storage; no message data, prompts, or model context are stored or modified. There is no network access, telemetry, or background timer. Turning stamps off clears all tracked stamps immediately, and the frame hook is removed when the plugin unloads.

## Development

```sh
bun install
bun run typecheck
bun test
bun run build
```

## License

MIT. See [LICENSE](./LICENSE).
