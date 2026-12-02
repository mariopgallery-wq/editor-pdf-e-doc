#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
node -e "const v=process.versions.node.split('.').map(Number); if (v[0] < 22) { console.error('Node.js 22 o superiore richiesto'); process.exit(1); }"
if [ ! -d node_modules ]; then npm install; fi
npm run dev
