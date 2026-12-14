# Claude Deck — instructions for coding agents

Claude Deck is a Ulanzi Studio plugin (Windows only) that puts the Claude Code CLI on a Ulanzi
D200X key. Users and their agents can follow this file to install it. Answer the user in their
language.

## Install (Windows)

1. Check the requirements:
   - Ulanzi Studio is installed and has been opened once: `%APPDATA%\Ulanzi\UlanziDeck` exists.
   - Claude Code is installed: `%USERPROFILE%\.local\bin\claude.exe` exists, or `claude` is on the PATH.
   - Node: use any Node 18+, or the one inside Ulanzi Studio:
     `C:\Program Files (x86)\Ulanzi Studio\nodejs\node.exe`.
2. Ask the user to **quit Ulanzi Studio** (tray icon › Exit). Do not kill its processes yourself.
3. From the repository root, in the user's own account (**not** an elevated shell):
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1 -Hooks
   ```
   This copies `plugin\com.ulanzi.claudekey.ulanziPlugin` into
   `%APPDATA%\Ulanzi\UlanziDeck\Plugins` and installs the hooks.
4. Ask the user to wait about 30 seconds, open Ulanzi Studio, and drag **Claude Deck › Claude**
   onto a key.

## Rules

- `~/.claude/settings.json` belongs to the user. Change it only through `scripts/hooks.js` or the
  installer: they write a backup first, **add** Claude Deck's hooks next to the existing ones and
  remove only their own. Never rewrite or reorder other hooks. Tell the user how to undo it
  (`node scripts\hooks.js uninstall`).
- Never commit or publish mascot artwork (`*.gif`, `assets/mascot/`, `%APPDATA%\ClaudeDeck\mascot`):
  it is third-party art. The optional mascot is imported by the user (see README, "Mascot").
- Never commit runtime files: `plugin/*/libs/bridge-port.js` (contains a session token), `debug.log`,
  `%APPDATA%\ClaudeDeck\config.json` (hook token).

## Check

```powershell
node scripts\hooks.js status     # expect state: 'ok'
node --test tests                # all tests pass
```

## Uninstall

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1 -Uninstall
```

Add `-Purge` to also delete `%APPDATA%\ClaudeDeck` (settings, hook token and mascot).
