# Security

## What the plugin touches

| Resource | Used for | Where it lives |
|---|---|---|
| `~/.claude/settings.json` | Claude Code hooks, **added** next to yours (never replaced). A backup is written before every change (`settings.json.claude-deck-<date>.bak`). Remove them with "Remove hooks" or `scripts/hooks.js uninstall`. | Your user folder |
| Local hook server | Receives the hook events from Claude Code on `127.0.0.1` only, protected by a random token | `%APPDATA%\ClaudeDeck\config.json` (port, token, language) |
| `libs/bridge-port.js` | Port and random **per-session** token of the loopback channel between the plugin and its panel | Git-ignored, rewritten on every start |
| Keyboard and window focus (user32) | Brings the session's terminal to the front; on an idle key, sends Shift+Tab (mode) or Alt+P (model). Keys are sent only after the right window is confirmed in front. | — |
| `%APPDATA%\ClaudeDeck\mascot` | The optional mascot GIFs, downloaded when you pick *With mascot* | Your computer only |

No data leaves the computer and there is no telemetry. The only network access is optional: when you
pick *With mascot* for the first time, the plugin downloads the public GIF files from Mascot Studio's
repository (`raw.githubusercontent.com/Harriszed/mascot-studio`), sending nothing but those requests.
Everything else talks only to `127.0.0.1`. The plugin keeps
only what a key needs (state, tool name, permission mode, process id, working folder). A pending
permission request is held in memory until it is answered; prompts, commands and tool output are
never written to disk or to the log (`debug.log` gets only event names, tool names and short ids).

## Approvals

- A tap approves **once**. A hold approves **for the session** using only the `addRules`
  suggestions Claude Code offers for that exact request, with destination `session` (memory only,
  nothing written to disk). The key never changes the permission mode and never adds folders.
- Requests younger than 0.5 s are ignored, so a tap already on its way cannot approve a request
  you have not seen.
- The terminal dialog keeps working: whatever you answer there is removed from the key.
- With Ulanzi Studio closed, the hooks fail fast and Claude Code behaves as if they were not there.

## Reporting a problem

Please use GitHub's private vulnerability reporting (Security › Report a vulnerability) for
anything sensitive. For other issues, open an issue, and do not attach logs with personal data.
