<#
  Claude Deck - Windows installer (run from the repository root, in your own user, not as Administrator)

    powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1            # copy the plugin
    powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1 -Hooks     # copy + install the Claude Code hooks
    powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1 -Dev       # junction instead of copy (live edits)
    powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1 -Uninstall # remove the plugin and the hooks
    powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1 -Uninstall -Purge  # also delete %APPDATA%\ClaudeDeck

  The hooks can also be installed later from the key panel ("Install hooks").
#>
param(
  [switch]$Dev,
  [switch]$Hooks,
  [switch]$Uninstall,
  [switch]$Purge
)
$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$PluginName = 'com.ulanzi.claudekey.ulanziPlugin'
$PluginSource = Join-Path $RepoRoot "plugin\$PluginName"
$StudioDir = Join-Path $env:APPDATA 'Ulanzi\UlanziDeck'
$PluginsDir = Join-Path $StudioDir 'Plugins'
$PluginDest = Join-Path $PluginsDir $PluginName
$DataDir = Join-Path $env:APPDATA 'ClaudeDeck'

function Find-Node {
  $candidates = @(
    "${env:ProgramFiles(x86)}\Ulanzi Studio\nodejs\node.exe",
    "$env:ProgramFiles\Ulanzi Studio\nodejs\node.exe"
  )
  foreach ($c in $candidates) { if ($c -and (Test-Path -LiteralPath $c)) { return $c } }
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  throw 'Node.js not found. Install Ulanzi Studio (it ships Node) or Node.js 18+.'
}

function Invoke-Hooks([string]$what) {
  $node = Find-Node
  & $node (Join-Path $RepoRoot 'scripts\hooks.js') $what
  if ($LASTEXITCODE -ne 0) { throw "hooks $what failed." }
}

function Remove-PluginDest {
  if (-not (Test-Path -LiteralPath $PluginDest)) { return }
  $item = Get-Item -LiteralPath $PluginDest -Force
  if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { $item.Delete() }  # junction: removes only the link
  else { Remove-Item -LiteralPath $PluginDest -Recurse -Force }
}

if (-not (Test-Path -LiteralPath $StudioDir)) {
  throw "Ulanzi Studio data folder not found: $StudioDir. Install and open Ulanzi Studio once first."
}

if ($Uninstall) {
  Invoke-Hooks 'uninstall'
  Remove-PluginDest
  if ($Purge -and (Test-Path -LiteralPath $DataDir)) { Remove-Item -LiteralPath $DataDir -Recurse -Force }
  Write-Output 'Claude Deck removed. Restart Ulanzi Studio.'
  exit 0
}

New-Item -ItemType Directory -Force -Path $PluginsDir | Out-Null
Remove-PluginDest

if ($Dev) {
  New-Item -ItemType Junction -Path $PluginDest -Target $PluginSource | Out-Null
  Write-Output "Plugin linked (dev): $PluginDest -> $PluginSource"
} else {
  New-Item -ItemType Directory -Force -Path $PluginDest | Out-Null
  Get-ChildItem -LiteralPath $PluginSource -Force | Where-Object { $_.Name -notin @('debug.log') } |
    ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $PluginDest -Recurse -Force }
  $runtime = Join-Path $PluginDest 'libs\bridge-port.js'
  if (Test-Path -LiteralPath $runtime) { Remove-Item -LiteralPath $runtime -Force }
  Write-Output "Plugin installed: $PluginDest"
}

if ($Hooks) { Invoke-Hooks 'install' }

Write-Output ''
Write-Output 'Done. Restart Ulanzi Studio: quit it from the tray icon, wait about 30 s, then open it again.'
if (-not $Hooks) { Write-Output 'Then drag the "Claude" action to a key and click "Install hooks" in its panel.' }
