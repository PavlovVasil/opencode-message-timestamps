# OpenCode Message Timestamps

Shows timestamps in the OpenCode TUI: above user messages (`time.created`) and appended to the assistant footer (`time.completed`) after the existing model, duration and tokens-per-second metadata, separated by ` · `.

## How it works

This is an OpenCode TUI plugin loaded through `exports["./tui"]`. It calls `Plugin.define`, registers a frame callback on the renderer and returns a cleanup function from `setup`.

OpenCode exposes no per-message plugin slot, so the plugin locates transcript rows by walking the private render tree. This is a private, layout-dependent integration: future OpenCode releases may break it until an upstream slot lands. Upstream PRs #67845 and #62530 are open and unmerged at the time of writing.

## Behaviour rules

- The assistant timestamp appears only when `time.completed` exists. Nothing is shown during streaming, and no timestamp is invented; interrupted responses without `completed` show nothing.
- Timezone and locale come from the system through `Intl`.
- Today shows time only (`HH:mm`, or `HH:mm:ss` with `showSeconds`). Other days prefix the date components in locale order, followed by the time (for example `15.06.2026 09:30:45` for `ro-RO` and `06.15.2026 09:30:45` for `en-US`).
- Narrow terminals drop the date first. If even the shortest time does not fit, the timestamp is omitted rather than overflowing.

## Install

The package is not published to npm yet. Build the local directory once, then reference it from your OpenCode config as a local plugin directory. The key that lists plugins, and the way options are attached, depend on your OpenCode version; consult the OpenCode plugin docs for that version. Options are passed to the plugin and arrive as `context.options`.

Options object:

```json
{
  "enabled": true,
  "userMessages": true,
  "assistantMessages": true,
  "showDate": true,
  "showSeconds": true
}
```

All defaults are `true`. Unknown keys are ignored, and malformed values fall back to the defaults.

## Compatibility

Verified only against OpenCode `v2.4.6` on WSL2: unit and adapter tests pass, and the integration is **not verified in a live TUI session**. A Windows native `v2.2.6` install exists on this machine, but the TUI plugin API there is **not verified**. macOS, non-WSL Linux, SSH, containers and the GUI/desktop client are untested. These statements are per build, not a version-range promise.

See [FEASIBILITY.md](./FEASIBILITY.md) for the research behind these constraints.

## Limitations

A single isolated adapter walks the private render tree. Unknown layouts are skipped per message, and hard errors disable the integration with at most one warning toast. It does not mutate global OpenCode state, and it touches no persisted data, prompts or LLM context.

## Privacy

No network access, no telemetry, no storage and no background timers.

## Uninstall

Remove the plugin entry from the OpenCode config and restart. Timestamps disappear and nothing else is modified.

## Development

```sh
bun install
bun run typecheck
bun test
bun run build
```

## License

MIT. See [LICENSE](./LICENSE).
