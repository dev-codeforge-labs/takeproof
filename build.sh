#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

if [ ! -d "node_modules" ]; then
  echo 'Dependencies are not installed. Run "npm ci" (or "npm install") first.' >&2
  exit 1
fi

echo "Building Takeproof packages, bridge bundles, and web interface..."
npm run build

echo "Packaging Takeproof tarball into dist/..."
npm run package

echo "Done. Package generated in dist/."
