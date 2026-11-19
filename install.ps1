# Puts this Windows machine on a MisterMime bus. Installs Bun and Claude Code if they're missing,
# then registers the MCP server with Claude Code. Usually started through install.bat.
#
#   .\install.ps1 <hub-url> <bus-key>     both come from "Copy setup command" in the dashboard
#   .\install.ps1                         asks for them
param([string]$Hub, [string]$Key)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function Test-Command($name) { [bool](Get-Command $name -ErrorAction SilentlyContinue) }

if (-not $Hub) { $Hub = Read-Host "Hub address (from the dashboard)" }
if (-not $Key) { $Key = Read-Host "Bus key" }

if (-not (Test-Command git)) {
  Write-Host "Claude Code on Windows needs Git for Windows. Install it from https://git-scm.com/download/win and run this again." -ForegroundColor Yellow
  exit 1
}

if (-not (Test-Command bun)) {
  Write-Host "Installing Bun..."
  Invoke-RestMethod https://bun.sh/install.ps1 | Invoke-Expression
  $env:Path = "$env:USERPROFILE\.bun\bin;$env:Path"
}

if (-not (Test-Command claude)) {
  Write-Host "Installing Claude Code..."
  Invoke-RestMethod https://claude.ai/install.ps1 | Invoke-Expression
  $env:Path = "$env:USERPROFILE\.local\bin;$env:Path"
}

Write-Host "Installing dependencies..."
bun install
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
bun src/cli.ts join $Hub $Key
exit $LASTEXITCODE
