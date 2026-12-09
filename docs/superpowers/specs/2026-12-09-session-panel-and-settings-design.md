# Session panel and settings dialog

Status: awaiting approval. Date: 2026-12-09.

## Intent

Two additions to `opencode-message-timestamps`: a sidebar block that answers "how long and how active is this conversation", and a native dialog to change the five display switches without hand-editing JSON.

## Goals

1. Sidebar block: when the conversation started (first message), last activity (last message), and the duration between them.
2. A `/timestamp-settings` command that opens a native `ui.dialog` and persists choices to `~/.config/opencode/message-timestamps.json`.
3. One logical commit per feature.

## Non-goals

- No collapse/expand state for the panel; three lines do not justify a stored toggle.
- No file watching: the settings file is read at setup and after each dialog save.
- No change to stamp placement, formatting, dedupe or the `enabled` toggle semantics.

## Anti-goals

- Writing `cli.json` from the dialog: the installer owns that file and concurrent writes would corrupt it.
- Per-frame filesystem access.

## Constraints

- `sidebar.content` render input is exactly `{ sessionID }`: no width, no height, and the slot rerenders every frame. Content must be O(1) and allocation-cheap.
- Duration must be derived; the host exposes no span helper.
- Files must be written through the existing hardened `writeConfigFile` (`src/install/config-file.ts`), never with `writeFileSync`.
- TypeScript, no `any`, English comments, bun for all tooling, no new runtime dependencies.

## Approaches considered

| Area | Options | Choice |
|---|---|---|
| Settings storage | (A) own JSON file; (B) `context.storage.store` only; (C) write `cli.json` | A |
| Panel data source | (i) the already-loaded message list; (ii) `data.session.get(sessionID).time` | (i) |
| Collapse | (x) self-rendered toggle with persisted state; (y) no collapse | (y) |

Why A: hand-editable, survives restarts, visible in version control. B leaves the state invisible and un-editable. C risks clobbering the installer's file.
Why (i): "first message" and "last message" are literally the ask; `SessionInfo.time.updated` also moves on non-message changes and `time.created` can precede the first message.
Why (y): YAGNI for three lines.

## Design — 1. Session panel

New pure module `src/session-summary.ts`:

- `summarizeSession(messages: readonly TimelineMessage[], now: number): SessionSummary | null`
  - `SessionSummary = { startedAt: number; lastActivityAt: number; elapsedMs: number }`
  - `startedAt` = smallest `time.created`; `lastActivityAt` = largest of `time.created`/`time.completed` across the list.
  - Empty or timeless list returns `null` and the panel renders nothing.
- `formatElapsed(ms: number): string` — `<1m`, `42m`, `2h 05m`, `3d 4h`. Neutral ASCII, no locale words, so no translations are introduced.

Rendering: register `context.ui.slot({ append: "sidebar.content", render })` once in `setup`, keep the returned unregister function and call it in teardown.

```
Sesiune
Început  14:03
Ultima   14:47 · acum 2 min
Durată   44m
```

Labels are English (`Session`, `Started`, `Last`, `Duration`) — the plugin's UI language today is English.

Open risk (spike before building): `SlotClaim.render` is typed `() => JSX.Element`, and this plugin has no JSX toolchain. First attempt builds the block with the host's own `@opentui/core` constructors and returns it via one localized cast. If the slot rejects a non-JSX element at runtime, the fallback is a JSX-capable build step — that decision is deferred until the spike shows which is needed. The spike must not be committed.

## Design — 2. Settings dialog

New module `src/settings-file.ts`:

- `resolveSettingsPath(env, platform, home): string` — directory of `resolveConfigPath(...)` plus `message-timestamps.json`.
- `loadSettingsFile(path): Config` — missing file, unreadable file or invalid JSON all return `DEFAULT_CONFIG`; never throws; always passes through `validateConfig`.
- `saveSettingsFile(path, config: Config): string | null` — delegates to `writeConfigFile`, returns the backup path or `null` on failure.

Precedence at setup: existing settings file, else `context.options`, else defaults.

Command `/timestamp-settings` (new slash command, aliases none): opens a `ui.dialog.select` whose options are the five keys plus `showSessionPanel`, each labelled with its current value, plus a `Done` option. Selecting a key flips it, persists via `saveSettingsFile`, applies it live, and reopens the dialog; selecting `Done` closes it. Saving failure surfaces through `ui.dialog.alert` and leaves the previous config in force.

Live application: `enabled` and per-position flags go through the existing adapter config getter; the panel selector reads the same config object.

Schema gains one key: `showSessionPanel: boolean`, default `true`. The five existing keys and their defaults are unchanged.

## Commit plan

1. `Add a session summary to the sidebar` — `src/session-summary.ts`, wiring, tests, README section.
2. `Configure display options from a dialog` — `src/settings-file.ts`, dialog command, schema key, tests, README.
3. `Document the session panel and settings file` — README only, if step 1 or 2 leave docs incomplete.

## My calls, for your review

- Panel labels in English, elapsed format ASCII (`2h 05m`), no turns/tokens (per your instruction).
- "Last activity" comes from the message list, not `session.updated`.
- No collapse.
- New schema key `showSessionPanel`.
- Settings file, not host storage.
