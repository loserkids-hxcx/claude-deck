"use strict";

/**
 * Traz para a frente a janela do terminal onde roda um processo (o claude de uma sessão) e,
 * opcionalmente, manda teclas para ela (ex.: Shift+Tab para trocar o modo de permissão).
 *
 * AttachConsole(pid) + GetConsoleWindow() dá a janela do console do processo:
 * - CMD (conhost): é a própria janela;
 * - Windows Terminal (ConPTY): é uma janela oculta cujo dono é a janela do terminal.
 * O toque sintético de Alt libera o SetForegroundWindow para um processo em segundo plano
 * (mesmo truque do Orca Deck). As teclas só são enviadas se a janela certa estiver na frente.
 */

const { execFile } = require("node:child_process");

const PS = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type @'
using System;
using System.Runtime.InteropServices;
public class DeckFocus {
  [DllImport("kernel32.dll")] public static extern bool FreeConsole();
  [DllImport("kernel32.dll")] public static extern bool AttachConsole(uint pid);
  [DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow();
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
}
'@
$target = [uint32]$env:CLAUDE_DECK_FOCUS_PID
[DeckFocus]::FreeConsole() | Out-Null
if (-not [DeckFocus]::AttachConsole($target)) { [Console]::Out.Write('noconsole'); exit 0 }
$h = [DeckFocus]::GetConsoleWindow()
[DeckFocus]::FreeConsole() | Out-Null
if ($h -eq [IntPtr]::Zero) { [Console]::Out.Write('nowindow'); exit 0 }
$owner = [DeckFocus]::GetWindow($h, 4)
if ($owner -ne [IntPtr]::Zero) { $h = [DeckFocus]::GetAncestor($owner, 3) }
if (-not [DeckFocus]::IsWindowVisible($h)) { [Console]::Out.Write('hidden'); exit 0 }
if ([DeckFocus]::IsIconic($h)) { [DeckFocus]::ShowWindow($h, 9) | Out-Null }
if ([DeckFocus]::GetForegroundWindow() -ne $h) {
  [DeckFocus]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
  [DeckFocus]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  [DeckFocus]::SetForegroundWindow($h) | Out-Null
  Start-Sleep -Milliseconds 150
}
if ([DeckFocus]::GetForegroundWindow() -ne $h) { [Console]::Out.Write('denied'); exit 0 }
$keys = "$env:CLAUDE_DECK_KEYS"
if ($keys) {
  $VK = @{ shift = 0x10; ctrl = 0x11; alt = 0x12; tab = 0x09; enter = 0x0D; esc = 0x1B; up = 0x26; down = 0x28; left = 0x25; right = 0x27; space = 0x20 }
  $EXT = @(0x25, 0x26, 0x27, 0x28)
  foreach ($combo in $keys.Split(';')) {
    if ($combo -match '^wait(\d+)$') { Start-Sleep -Milliseconds ([int]$Matches[1]); continue }
    $vks = @()
    foreach ($k in $combo.Split('+')) {
      if ($VK.ContainsKey($k)) { $vks += $VK[$k] } elseif ($k.Length -eq 1) { $vks += [int][char]$k.ToUpper() } else { [Console]::Out.Write("badkey:$k"); exit 0 }
    }
    foreach ($v in $vks) { $f = if ($EXT -contains $v) { 1 } else { 0 }; [DeckFocus]::keybd_event([byte]$v, 0, $f, [UIntPtr]::Zero) }
    [array]::Reverse($vks)
    foreach ($v in $vks) { $f = if ($EXT -contains $v) { 3 } else { 2 }; [DeckFocus]::keybd_event([byte]$v, 0, $f, [UIntPtr]::Zero) }
    Start-Sleep -Milliseconds 60
  }
}
[Console]::Out.Write('ok')
`;

/**
 * Resolve "ok" ou o motivo da falha (nopid, noconsole, nowindow, hidden, denied, error).
 * keys: lista como ["shift+tab"] ou ["alt+p", "wait400", "down", "s"]. Nunca rejeita.
 */
function focusProcess(pid, keys = []) {
  return new Promise((resolve) => {
    if (!pid) return resolve("nopid");
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", PS],
      { env: { ...process.env, CLAUDE_DECK_FOCUS_PID: String(pid), CLAUDE_DECK_KEYS: keys.join(";") }, windowsHide: true, timeout: 15000 },
      (err, out) => resolve(err ? "error" : String(out || "").trim() || "error"),
    );
  });
}

module.exports = { focusProcess };
