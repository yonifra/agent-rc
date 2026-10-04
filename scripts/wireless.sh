#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE=""
for candidate in "$(command -v node || true)" /opt/homebrew/bin/node /usr/local/bin/node; do
  if [[ -x "$candidate" ]] && "$candidate" -e \
    'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 24 || (major === 24 && minor >= 3) ? 0 : 1)'; then
    NODE="$candidate"
    break
  fi
done
if [[ -z "$NODE" ]]; then
  echo "Agent RC requires Node >=24.3. Install a supported Node version first." >&2
  exit 1
fi
if [[ ! -f "$ROOT/node_modules/tsx/package.json" ]]; then
  echo "Dependencies are missing. Run npm ci in $ROOT first." >&2
  exit 1
fi
export PATH="$(dirname "$NODE"):$PATH"
cd "$ROOT"
exec "$NODE" --import tsx scripts/wireless.ts "$@"
