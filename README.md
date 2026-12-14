# Claude Deck — Claude Code on a Ulanzi D200X key

**English** · [Português (Brasil)](README.pt-BR.md)

A **Ulanzi Studio** plugin that puts the **[Claude Code](https://code.claude.com) CLI** on a key of
the **Ulanzi D200X**: it opens Claude in a terminal, shows what it is doing and approves permission
requests, on **Windows**.

![Claude Deck keys, dark theme: call Claude, ready, thinking, running, approve, done and error](docs/media/keys.png)

![The same keys in the light theme](docs/media/keys-light.png)

## Features

- **One key opens Claude Code** in Windows Terminal or CMD, in the folder you choose (default: the
  drive root). Use several keys, each with its own folder and settings: one per project, for example.
- **Live state on the key:** *Ready* (with the permission mode: MANUAL, EDITS, PLAN, AUTO…),
  *Thinking*, *Reading*, *Writing*, *Running*, *Searching*, *On the web*, *Agents*, *Done* and *Error*.
- **Approve from the deck:** when Claude asks for permission the key turns into a pulsing green
  **APPROVE**, with the tool name.
  - **Tap** approves once.
  - **Hold** approves for the session: only the rule Claude Code suggests for that exact command,
    kept in memory. The key never changes the permission mode.
  - The terminal dialog keeps working: answer wherever you are.
- **Idle key shortcuts** (configurable): **tap** switches the permission mode (Shift+Tab), **hold**
  switches the model (Alt+P). While Claude works, a tap brings its window to the front.
- **Several sessions:** a key follows the sessions it opened (or all of them, if you want) and shows
  the most urgent one, with `+N` for the others.
- **Dark or light theme** in Claude's colors (Crail, Pampas, Dark, blue and green). The "call Claude"
  key is the Claude symbol: Pampas on Crail (dark) or Crail on Pampas (light).
- **English or Portuguese:** follows Ulanzi Studio's language, or pick one in the key panel.
- **Optional animated mascot:** pick *With mascot* and the pixel mascot from
  [Mascot Studio](https://github.com/Harriszed/mascot-studio) is downloaded for your personal use and
  acts out each state, the "call Claude" key included. See [Mascot](#mascot-optional).
- **Lives next to other hooks:** the plugin only **adds** its hooks to `~/.claude/settings.json`,
  with a backup, and removes only its own. Sessions from [Orca](https://github.com/stablyai/orca)
  are ignored, so [Orca Deck](https://github.com/loserkids-hxcx/orca-deck) can run side by side.

## How the key works

| Key shows | Tap | Hold |
|---|---|---|
| Claude symbol (no session) | open `claude` | open `claude` |
| **APPROVE** | approve once | approve for the session (only the requested command's rule) |
| **READY** / **DONE** | switch mode (Shift+Tab) · or just bring the window | switch model (Alt+P) · or open another session |
| Working (thinking, running…) | bring the window to the front | open another session |

The hold time is adjustable per key (0.6 to 3 s, default 1 s).

## Requirements

- **Windows 10 or 11** with **Ulanzi Studio 3.x** and a **D200X** (D200 and D200H should work too).
  Open Studio at least once before installing.
- **[Claude Code](https://code.claude.com)** installed (`claude.exe` in `%USERPROFILE%\.local\bin`
  or on the PATH).
- **Windows Terminal** is recommended (CMD works too).
- Nothing else: the plugin uses the Node.js that ships with Ulanzi Studio.

macOS and Linux are not supported for now. The plugin uses Windows APIs to find and focus the
terminal, and Ulanzi Studio has no Linux version.

## Install

**Quit Ulanzi Studio first** (tray icon › Exit). Run the commands **in your own user, not as
Administrator**: an elevated shell installs into the admin account's folders.

### Option A — from the release (no clone)

Ulanzi Studio has no "install plugin from file" button: a local plugin is just a folder inside
Studio's `Plugins` folder. In PowerShell, one command:

```powershell
$dst = "$env:APPDATA\Ulanzi\UlanziDeck\Plugins"; $zip = "$env:TEMP\claudedeck.zip"; New-Item -ItemType Directory -Force $dst | Out-Null; curl.exe -fsSL -o $zip "https://github.com/loserkids-hxcx/claude-deck/releases/latest/download/com.ulanzi.claudekey.ulanziPlugin.zip"; tar -xf $zip -C $dst; Remove-Item $zip; Write-Host "Installed to: $dst\com.ulanzi.claudekey.ulanziPlugin"
```

By hand instead:
1. Download `com.ulanzi.claudekey.ulanziPlugin.zip` from the
   [latest release](https://github.com/loserkids-hxcx/claude-deck/releases/latest).
2. Extract it and move the `com.ulanzi.claudekey.ulanziPlugin` folder, **the one that contains
   `manifest.json`**, into `%APPDATA%\Ulanzi\UlanziDeck\Plugins`. Watch out for Windows "Extract All":
   it adds one extra folder level.

To update, run the same command again (or replace the folder). Your settings and the mascot live in
`%APPDATA%\ClaudeDeck` and are kept.

### Option B — from the repository

```powershell
git clone https://github.com/loserkids-hxcx/claude-deck.git
cd claude-deck
powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1 -Hooks
```

The installer copies the plugin into Studio's `Plugins` folder, and `-Hooks` also installs the
Claude Code hooks. Other options:

| Option | What it does |
|---|---|
| *(none)* | copy the plugin only (install the hooks later from the key panel) |
| `-Dev` | link the folder instead of copying it (a junction, for live edits) |
| `-Uninstall` | remove the hooks and the plugin (add `-Purge` to delete `%APPDATA%\ClaudeDeck` too) |

To update: `git pull` and run the installer again.

### Then

1. **Open Ulanzi Studio.** After quitting it, wait about **30 seconds** before opening it again:
   reopening too soon kills the plugin services and the keys freeze.
2. Find **Claude Deck** in the action list and drag **Claude** onto a key.
3. In the key panel, click **Install hooks** (not needed if you used `-Hooks`).
4. Press the key. Sessions that were already open only show up after being reopened.

## Key panel

Per key:

- **Open in:** Windows Terminal or Command Prompt (CMD).
- **Folder:** where Claude starts. Empty = the drive root (`C:\`). It can be a projects folder (you
  pick the project inside Claude) or a single project.
- **Follow:** only the sessions opened by this key, or all sessions (except Orca's).
- **Tap (ready)**, **Hold (ready)** and **Hold time**.

For every key:

- **Language:** Automatic (Studio's language), Português or English.
- **Theme:** Dark or Light.
- **Mascot:** with (downloaded the first time) or without (the Claude symbol and the terminal art).
- **Claude Code hooks:** install, update and remove.

## Claude Code hooks

The hooks are how the key knows what Claude is doing. The plugin **adds** them to
`~/.claude/settings.json`:

- it writes a backup first (`settings.json.claude-deck-<date>.bak`);
- it leaves every other hook alone, even hooks on the same events;
- they only talk to `127.0.0.1`, with a random token (port and token in
  `%APPDATA%\ClaudeDeck\config.json`);
- with Ulanzi Studio closed, Claude Code runs normally.

From a clone you can also manage them from the command line, with any Node 18+ or Studio's
(`C:\Program Files (x86)\Ulanzi Studio\nodejs\node.exe`):

```powershell
node scripts\hooks.js status
node scripts\hooks.js install
node scripts\hooks.js uninstall
```

## Mascot (optional)

The pixel mascot comes from **[Mascot Studio](https://github.com/Harriszed/mascot-studio)**, an
unofficial community project. The Claude character belongs to Anthropic and that project grants no
redistribution license, so Claude Deck **does not ship it**: it is for your personal use, downloaded
from the source onto your own computer.

![With the mascot: the "call Claude" key and the state keys, dark and light themes](docs/media/mascot.gif)

<sub>Preview only: the mascot artwork is not part of this project (see [docs/CREDITS.md](docs/CREDITS.md)).</sub>

To use it, set **Mascot** to *With mascot* in any key panel. The first time, the plugin downloads
the animations it needs from Mascot Studio's GitHub repository (a few seconds) and switches every key;
after that, *With* and *Without* switch instantly. The "call Claude" key then shows the large animated
mascot, and each state key gets its animations. *Without mascot* goes back to the Claude symbol and
the terminal art; the downloaded files are kept.

- The GIFs are saved in `%APPDATA%\ClaudeDeck\mascot`. Nothing from them is executed, and nothing
  about you is sent: the plugin only requests the public GIF files.
- Offline, or to use your own copy: `node scripts\import-mascots.js path\to\mascot-studio` (from a
  clone of this repository) imports a local clone or download of Mascot Studio instead.

## Uninstall

1. In the key panel, click **Remove hooks** (twice, to confirm), or run
   `node scripts\hooks.js uninstall` from a clone.
2. Quit Ulanzi Studio and delete `%APPDATA%\Ulanzi\UlanziDeck\Plugins\com.ulanzi.claudekey.ulanziPlugin`.
3. Optional: delete `%APPDATA%\ClaudeDeck` (settings and mascot).

From a clone, `scripts\install-windows.ps1 -Uninstall -Purge` does all three.

## Known limits

- The D200X does not show long animated GIFs (it shows a yellow "?"), so every animation is kept
  short (36 frames at most).
- Ulanzi Studio's SDK cannot switch pages: when a key asks for approval, the deck does not jump to it.
- Model switching: the *More models* entry of Claude's model picker cannot be opened from the key.
  Hold again and the picker goes back to the top.
- The terminal is found from the `claude` process. Sessions opened before the plugin started only
  get their window after being reopened.
- The Claude desktop app is not supported yet.

## Development

```powershell
node --test tests                 # tests (sessions, approvals, hook installer, art, language)
node scripts\generate-icons.js    # plugin icons from the built-in art
node scripts\package.js           # release zip in dist\release (refuses GIFs and runtime files)
```

No `npm install` needed: there are no dependencies. After editing the plugin, restart Ulanzi
Studio. The plugin log is `plugin\com.ulanzi.claudekey.ulanziPlugin\debug.log` (git-ignored).
How it works: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Security notes: [SECURITY.md](SECURITY.md).

```text
plugin/com.ulanzi.claudekey.ulanziPlugin/   the Ulanzi Studio plugin (manifest, service, art, panel)
scripts/                                    installer, hooks, mascot import, icons, packaging
tests/                                      node:test suite
docs/                                       architecture, README images, release notes
```

## License and credits

[MIT](LICENSE). Unofficial project, not affiliated with Anthropic or Ulanzi. "Claude" and "Claude
Code" are Anthropic's trademarks, used only to name what the plugin works with. The Studio
protocol, the SVG/GIF renderer and the GIF tools come from
[Orca Deck](https://github.com/loserkids-hxcx/orca-deck) (MIT, same author). The renderer uses
[resvg-js](https://github.com/yisibl/resvg-js) (MPL-2.0, `libs/core/vendor/resvg/LICENSE`) and
[omggif](https://github.com/deanm/omggif) (MIT). Third-party artwork: [docs/CREDITS.md](docs/CREDITS.md). The Claude symbol on the "call Claude" key comes from
[Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Claude_AI_symbol.svg) (CC0 public domain
dedication); the symbol is Anthropic's trademark. The optional mascot is not part of this project
(see [Mascot](#mascot-optional)).

---

## 🍻 Buy Me a Cold One!

If this tool made your dev life a little easier, consider tossing a few bucks my way so I can grab a cold beer after pushing commits. Any amount helps and keeps this project alive!

[![Donate using Liberapay](https://liberapay.com/assets/widgets/donate.svg)](https://en.liberapay.com/loserkids/donate)

> **Note:** You can easily set a one-time donation by canceling the renewal right after your first payment!
