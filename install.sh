#!/usr/bin/env bash
# Puts this Mac or Linux machine on a MisterMime bus. Installs Bun and Claude Code if they're missing,
# then registers the MCP server with Claude Code.
#
#   ./install.sh <hub-url> <bus-key>      both come from "Copy setup command" in the dashboard
#   ./install.sh                          asks for them
set -euo pipefail
cd "$(dirname "$0")"

HUB="${1:-}"
KEY="${2:-}"
[ -n "$HUB" ] || read -rp "Hub address (from the dashboard): " HUB
[ -n "$KEY" ] || { read -rsp "Bus key: " KEY; echo; }

if ! command -v bun >/dev/null 2>&1; then
  echo "Installing Bun..."
  curl -fsSL https://bun.sh/install | bash
  export PATH="$HOME/.bun/bin:$PATH"
fi

if ! command -v claude >/dev/null 2>&1; then
  echo "Installing Claude Code..."
  curl -fsSL https://claude.ai/install.sh | bash
  export PATH="$HOME/.local/bin:$PATH"
fi

echo "Installing dependencies..."
bun install
bun src/cli.ts join "$HUB" "$KEY"
