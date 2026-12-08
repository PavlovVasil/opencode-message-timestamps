# OpenCode Message Timestamps — Feasibility Study (Phase 1)

Date: 2026-12-08. Research only: no code, no scaffold, no publish.

## 1. Versions

| Environment | Installed | How |
| --- | --- | --- |
| WSL2 | `opencode v2.4.6` | `/home/alexandrutanase/.opencode/bin/opencode` (native installer, 273 MB) |
| Windows native | `opencode v2.2.6` | bun global `@opencode/cli@2.2.6`, real exe `.../@opencode/cli-windows-x64-baseline/bin/opencode.exe` (265 MB) |
| Latest stable | `v2.4.6` | released 2026-12-08T06:21:40Z, commit `9f37636` |

No npm-global installs on either side. The two installations are two minor versions apart (2.4.6 vs 2.2.6); any compatibility claim must be stated per version.

## 2. Upstream status (verified against the GitHub API)

All four items are feature requests/PRs against `anomalyco/opencode` (the repository is `anomalyco/opencode`, not `sst/opencode`).

| Item | Purpose | State | Merged | In any of the last 10 releases |
| --- | --- | --- | --- | --- |
| PR #67845 | restore user message timestamps; adds `session.timestamps` (default `false`), `session.toggle.timestamps` | open | no | no |
| PR #62530 | assistant footer completion time; `session.timestamps`, `session.date_format` (`locale`/`friendly`/`dd-mon-yyyy`/`iso`), `message.time.completed` | open | no | no |
| PR #62156 | `session.message.footer` slot, experimental GUI plugin API only | closed | no | no |
| PR #46562 | host slot `assistant_message_footer` + `internal:assistant-message-footer` (closes #46268) | closed | no | no |

Related issues: #46268 open (per-assistant-message footer slot requested; footer is hard-coded in `packages/tui/src/routes/session/index.tsx`), #49742 open, #53192 open, #42498 open, #42782 closed 2026-10-16, #57929 closed, #35348 (v1 had `/timestamps`).

The two PRs are separate implementations that both introduce a key named `session.timestamps`; they are not integrated and their config semantics differ. Nothing is released.

Earlier code search showed the feature on `dev`, but raw-file verification of `dev` head `6b228b48` (2026-12-08) and of tag `v2.4.6` finds no `showTimestamps`, no `session.timestamps` and no `todayTimeOrDateTime`: the search index had matched PR branches. The code exists only on the open PR branch `sai-sy:timestamps` at `875bd9d7` (+69/−0, 7 files): `const showTimestamps = createMemo(() => config.session?.timestamps ?? false)` (L254), the toggle command at L1330-1338, and user-message rendering at L2677-2679 with `<Show when={ctx.config.session?.timestamps}>` and `Locale.iso(props.message.time.created)`. The PR defines `Locale.iso` and does not use `todayTimeOrDateTime` or `session.date_format`.

## 3. What is already native

- v1.x TUI had a `/timestamps` toggle for user message creation times.
- v2 TUI has no timestamp toggle. Verified on the installed WSL build `v2.4.6` by binary string search: 0 occurrences of `session.toggle.timestamps`, `todayTimeOrDateTime`, `session.timestamps`, `Locale.date`, `date_format`, `message.footer`, `assistant_message_footer`, `"Toggle message timestamps"`, `"/timestamps"`. Controls in the same binary matched (`"Toggle thinking"` 3x, `session.toggle` 9x), so the search itself is valid. Windows `v2.2.6` shows the same zero counts.
- The assistant footer already shows model, duration and tokens/s; it renders no wall-clock completion time.
- Message data is available: `time.created` / `time.completed` on persisted messages, both exposed through the SDK/API and the plugin data layer.

Conclusion: neither requested position is native in v2.2.6 or v2.4.6.

## 4. Public TUI plugin API

Documented TUI slots (`context.ui.slot({ prepend|append|before|after|replace, render })`):

`app`, `home.footer`, `home.footer.status`, `prompt.footer`, `prompt.footer.status`, `prompt.footer.file`, `session.composer.top`, `sidebar.content`, `sidebar.footer`, `session.panel`.

There is no message-scoped slot: no assistant-message footer, no user-message header, no per-message row. The API therefore provides data access (`context.data.session.message.list/get/sync/invalidate`) but no per-message rendering position. `api.slots.register` is not documented on the public plugin page and remains unverified.

Result: the public API does **not** support either requested position.

## 5. Independent plugin viability without private UI manipulation

Not viable. Rendering at the assistant footer requires either a public per-message slot (does not exist; #46268 open, #46562 closed unmerged) or traversal of the private OpenTUI render tree. The existing plugin `@fatihdogmus/opencode-message-timestamps` (npm `1.0.0`, MIT, assistant footer only, `@opencode/plugin@2.3.2`, peer `@opentui/core >=0.8.4`, node >=26) confirms both the gap and the workaround:

- it states in its own README "There is no public plugin slot for the assistant footer";
- it registers `context.renderer.setFrameCallback(update)`, walks `context.renderer.root`, matches transcript rows by `id` regex `/^session-part:([^:]+):/`, descends row -> footer box -> text -> spans, validates the span text against the agent label plus ` · ` separators, then appends a `TextNodeRenderable`;
- it is explicitly layout-dependent ("the ONLY host-layout-dependent part"), fail-closed on any error (`failed = true`, dispose, one toast), and cleans up on disable/reload by removing the frame callback and destroying its nodes;
- it is declared tested only on OpenCode 2.4.0, with no OpenCode peer range; it does not cover user messages.

So: assistant footer is reachable only through private internals; the user-message top position has no proven mechanism at all (no public slot, no existing plugin).

## 6. Smallest viable approach

Per the agreed order of preference:

- A. Official plugin API — rejected: no per-message extension point.
- B. Upstream contribution — **recommended**. #62530 and #67845 already implement exactly the two requested positions, with config and tests. Note that #67845 formats the user timestamp with `Locale.iso`, not the `HH:mm:ss` / `DD.MM.YYYY HH:mm:ss` format requested in the behaviour spec, so it would need a format change even after merge. The smallest viable path is to get those merged (or carry them as a patch), not to build a parallel plugin. Waiting for a release is the zero-risk option.
- C. Version-specific private adapter — technically possible for the assistant footer (proven by the existing plugin), unproven for the user-message top, and it violates the "no private UI manipulation" preference. Not proposed without explicit approval.

If a plugin is still wanted after this report, the honest minimum is: assistant-footer timestamp via the same render-tree traversal, user-message timestamp not implementable through public API, and every such integration gated on a layout/version check with fail-closed behaviour.

## 7. Risks and compatibility limits

- Private render-tree access breaks on any TUI layout change; supported set is effectively "the exact builds tested", not a version range.
- The two upstream PRs are open and unmerged; they may change or be dropped, and their shared `session.timestamps` key may be redefined before release.
- Two minor versions between the Windows (2.2.6) and WSL (2.4.6) installs means a single artefact may not behave identically on both; per-version verification is required.
- No public cleanup contract for per-message injection; cleanup depends on `setFrameCallback` removal plus manual node disposal, which is only as reliable as the private API it uses.
- The `dev`-branch code that appears to implement the feature is unreleased; relying on it would be relying on undocumented, unmerged behaviour.
- A plugin cannot make timestamps appear in the user-message position safely; any attempt would be a private-layout hack with unknown failure modes.
- Compatibility must be stated per build: v2.4.6 (WSL) and v2.2.6 (Windows) both lack the feature and were verified by binary string search.

## 8. Test strategy (realistic)

- Automated: pure formatting/config unit tests only (they do not need a TUI). Formatting: locale, timezone, DST, day/month/year boundaries, missing `completed` fallback to `created`, interrupted responses, invalid/disabled config.
- Manual integration, mandatory on both **Windows native (v2.2.6)** and **WSL2 (v2.4.6)**: user-message and footer rendering, consecutive messages, multiple assistant turns, tool-heavy responses, interrupted/failed responses, enable/disable, reload, dispose cleanup, unsupported layouts, narrow-terminal resize.
- Untested and documented as such: macOS, Linux distributions other than the WSL2 environment above, SSH sessions, containers, GUI/desktop client, other IDE terminals.
- No claim of success without real command output; anything not run is marked "not verified".

## 9. Recommendation

Do not build a plugin now. The requested feature is two open upstream PRs, and the public plugin API exposes no per-message rendering slot. Recommended action: pursue #67845 and #62530 upstream (or wait for them), and re-run this feasibility check when either lands in a stable release. If a private adapter is nevertheless required, that decision needs explicit approval, and it can cover the assistant footer only.

## Appendix: evidence commands

- `opencode --version` (WSL) -> `v2.4.6`; `powershell.exe -NoProfile -Command "opencode --version"` -> `v2.2.6`
- Binary string counts on both installed executables (0 hits for the feature identifiers, non-zero control hits)
- GitHub REST API: PR #67845, #62530, #62156, #46562; issues #46268, #49742, #53192, #42498, #42782; `/releases/latest` -> `v2.4.6`
- Docs: https://opencode.ai/docs/build/plugins/cli/ (slot list)
- npm: `@fatihdogmus/opencode-message-timestamps@1.0.0`
