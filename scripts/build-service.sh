#!/bin/sh
set -eu
APP_DIR="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
cd "$APP_DIR"
npm --prefix web ci --include=dev
npm run build
BROWSERARENA_RESULTS_DIR="$APP_DIR/results" NODE_ENV=production npm --prefix web run build
# Keep the source results intact; the runtime seeds only missing PVC files.
node -e 'const fs=require("node:fs");fs.rmSync("seed-results",{recursive:true,force:true});fs.cpSync("results","seed-results",{recursive:true})'
