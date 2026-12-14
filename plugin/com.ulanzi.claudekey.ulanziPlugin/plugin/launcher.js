"use strict";

/**
 * Abre o Claude Code CLI numa janela nova (Windows Terminal ou CMD), na pasta escolhida.
 * Quem roda o claude é bin/claude-deck.cmd: define CLAUDE_DECK=1 e acha o claude.exe.
 */

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, execFile } = require("node:child_process");

const SCRIPT = path.join(__dirname, "bin", "claude-deck.cmd");

/** Raiz do disco do sistema (ex.: C:\). */
function rootFolder() {
  return `${process.env.SystemDrive || "C:"}\\`;
}

/** Pasta onde o claude abre: a escolhida, ou a raiz quando vazia. */
function resolveFolder(pasta) {
  const p = String(pasta || "").trim().replace(/^"(.*)"$/, "$1");
  return p ? path.resolve(p) : rootFolder();
}

function folderExists(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Caminho do claude.exe instalado pelo instalador oficial, ou null. */
function findClaude() {
  const p = path.join(os.homedir(), ".local", "bin", "claude.exe");
  return fs.existsSync(p) ? p : null;
}

/**
 * Caminho do wt.exe, ou null. É um alias de execução (reparse point de 0 bytes): existsSync/stat
 * falham nele, então usar lstat.
 */
function findWindowsTerminal() {
  const p = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Microsoft", "WindowsApps", "wt.exe");
  try {
    fs.lstatSync(p);
    return p;
  } catch {
    return null;
  }
}

/** Aspas para a linha de comando do cmd.exe (sem escapar barras: o cmd não usa \ como escape). */
const q = (s) => `"${String(s).replace(/"/g, "")}"`;

/** Identificador da tecla: só letras, números, - e _ (vai para a linha de comando). */
const safeId = (id) => String(id || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40) || "1";

function openInCmd(folder, keyId) {
  // start "título" /D "pasta" "script" id  — abre um console novo; o cmd de fora some logo.
  const line = `/d /c start "Claude" /D ${q(folder)} ${q(SCRIPT)} ${safeId(keyId)}`;
  const child = spawn("cmd.exe", [line], { detached: true, stdio: "ignore", windowsHide: true, windowsVerbatimArguments: true });
  child.unref();
}

function openInWindowsTerminal(wt, folder, keyId) {
  return new Promise((resolve, reject) => {
    // No wt, ";" separa comandos: escapar na pasta. Barra final de "C:\" não pode virar \" na aspa.
    const dir = folder.replace(/;/g, "\\;").replace(/\\$/, "\\\\");
    const line = `-w new --title Claude -d ${q(dir)} ${q(SCRIPT)} ${safeId(keyId)}`;
    const child = spawn(wt, [line], { detached: true, stdio: "ignore", windowsVerbatimArguments: true });
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}

/**
 * Abre o claude. Retorna { via, folder }. Lança erro com .code "folder_missing".
 * Se o Windows Terminal não existir, cai para o CMD. Sem claude.exe, o script tenta o do PATH.
 */
async function launchClaude({ pasta = "", abrirEm = "wt", keyId = "" } = {}) {
  const folder = resolveFolder(pasta);
  if (!folderExists(folder)) throw Object.assign(new Error(`Pasta não encontrada: ${folder}`), { code: "folder_missing" });
  if (abrirEm !== "cmd") {
    const wt = findWindowsTerminal();
    if (wt) {
      try {
        await openInWindowsTerminal(wt, folder, keyId);
        return { via: "wt", folder };
      } catch {
        /* cai para o CMD */
      }
    }
  }
  openInCmd(folder, keyId);
  return { via: "cmd", folder };
}

/** Abre o seletor de pasta do Windows. Resolve o caminho escolhido ou "" se cancelar. */
function pickFolder(initial = "", description = "Pasta onde o Claude vai abrir / Folder where Claude opens") {
  const ps = [
    "[Console]::OutputEncoding = [Text.Encoding]::UTF8",
    "Add-Type -AssemblyName System.Windows.Forms",
    "$d = New-Object System.Windows.Forms.FolderBrowserDialog",
    "$d.Description = $env:CLAUDE_DECK_PICK_TEXT",
    "$d.ShowNewFolderButton = $true",
    "if ($env:CLAUDE_DECK_PICK -and (Test-Path -LiteralPath $env:CLAUDE_DECK_PICK)) { $d.SelectedPath = $env:CLAUDE_DECK_PICK }",
    "$o = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false }",
    "if ($d.ShowDialog($o) -eq 'OK') { [Console]::Out.Write($d.SelectedPath) }",
  ].join("; ");
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-Command", ps],
      { env: { ...process.env, CLAUDE_DECK_PICK: initial, CLAUDE_DECK_PICK_TEXT: description }, windowsHide: true, timeout: 10 * 60 * 1000 },
      (err, out) => resolve(err ? "" : String(out || "").trim()),
    );
  });
}

module.exports = { rootFolder, resolveFolder, folderExists, findClaude, findWindowsTerminal, launchClaude, pickFolder };
