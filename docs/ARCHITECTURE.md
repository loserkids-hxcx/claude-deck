# Architecture

Claude Deck is a Node service that Ulanzi Studio runs for the plugin (`plugin/app.js`), plus a
property inspector (the key panel, `property-inspector/`). It needs no dependencies: it runs on
the Node that ships inside Ulanzi Studio.

```text
 Claude Code (terminal) ──hooks──▶ 127.0.0.1 hook server ──▶ Sessions ──▶ key art (SVG ▶ GIF) ──▶ D200X
        ▲                              (token)              (state per        ▲
        │                                                    session_id)      │
        └──── approve (PermissionRequest reply) ◀── tap / hold ◀──────────────┘
```

## Files

| File | Role |
|---|---|
| `plugin/app.js` | Studio protocol, one `ClaudeAction` per key, panel actions |
| `plugin/hooks-config.js` | Installs/removes the hooks in `~/.claude/settings.json` (backup first, adds next to other hooks, recognizes its own by URL) |
| `plugin/hook-server.js` | HTTP server on `127.0.0.1`, token-checked; holds the `PermissionRequest` connection open until the key answers |
| `plugin/sessions.js` | One entry per `session_id`: state, tool, mode, pid, pending requests; approval and expiry |
| `plugin/launcher.js` | Opens `claude` in Windows Terminal or CMD (`plugin/bin/claude-deck.cmd`), folder picker |
| `plugin/focus.js` | Finds the session's console window from its pid, brings it to the front, sends keys |
| `plugin/art.js` | Key art and the dark/light themes: Claude symbol (`plugin/claude-logo.js`), mascot or the built-in terminal art, state bar, border. GIFs keep the theme colors exact (`render-worker.js` reserves palette slots for them). |
| `plugin/mascot.js`, `plugin/mascot-import.js` | Optional mascot: downloaded from Mascot Studio's repository the first time *With mascot* is picked (never shipped), clips per theme, crop, frames |
| `libs/core/` | Studio WebSocket client, base action, SVG/GIF renderer (resvg wasm + omggif) — from Orca Deck |

## Hooks

| Event | Type | Why |
|---|---|---|
| `SessionStart`, `SessionEnd` | `command` (`cmd` + `curl`) | `SessionStart` only accepts command hooks; a command can pass `%CLAUDE_PID%` (the exact pid of the `claude` process), which an HTTP hook cannot. `SessionEnd` as HTTP prints an error when Studio is closed. |
| `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `Stop`, `StopFailure` | `http`, 3 s | State changes; answered immediately |
| `PermissionRequest` | `http`, 600 s | Held open until the key answers (or the request expires) |

HTTP hooks send headers built from environment variables (`allowedEnvVars`): `CLAUDE_DECK` (the
key id, set by `claude-deck.cmd`), `CLAUDE_CODE_ENTRYPOINT` and `ORCA_APP_VERSION`. Sessions from
Orca are ignored (Orca has its own deck plugin), so both can be installed side by side.

What was verified before building it:

- While the `PermissionRequest` hook waits, the terminal dialog keeps working. Answering `allow`
  from the hook closes the dialog ("Allowed by PermissionRequest hook").
- Claude Code does **not** close the hook connection when you answer in the terminal. A pending
  request therefore expires on `PostToolUse`/`PostToolUseFailure` of the same call, `Stop`,
  `StopFailure`, `UserPromptSubmit`, `SessionEnd`, or when the `claude` process dies.
- `updatedPermissions` with destination `session` works and stays in memory only.
- When the hook server is down, hooks fail fast and Claude Code goes on normally.

## Key behavior

States (by priority, the most urgent session is shown): waiting (APPROVE) › error › working
(thinking, reading, writing, running, searching, web, agents, tool) › done › ready.

- **Approve:** tap = once; hold = `addRules` suggestions only, destination `session`. Never
  `setMode`, never directories. Requests younger than 0.5 s are ignored.
- **Idle key:** tap sends Shift+Tab (cycles the permission mode), hold sends Alt+P ↓ `s` (next
  model, for this session). Keys are sent only after the session's window is confirmed in front.
- **Focus:** `AttachConsole(pid)` + `GetConsoleWindow`; in Windows Terminal the real window is the
  owner of the pseudo-console window. A synthetic Alt tap allows `SetForegroundWindow`.

## D200X limits

- Keys are 196 × 196. Long animated GIFs are not shown on the device (a yellow "?" appears; they
  do show in Studio): every animation is kept at 36 frames or fewer.
- The SDK has no command to switch pages or profiles, so the deck cannot jump to the key.
- The wide screen belongs to the system (clock/background): the plugin does not draw there.
