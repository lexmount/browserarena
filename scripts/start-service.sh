#!/bin/sh
set -eu
APP_DIR="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
cd "$APP_DIR"
if [ "${BROWSERARENA_SERVICE:-benchmark}" = web ]; then
  : "${BROWSERARENA_DATA_DIR:=/data/browserarena}"
  : "${BROWSERARENA_RESULTS_DIR:=/app/results}"
  export BROWSERARENA_DATA_DIR BROWSERARENA_RESULTS_DIR
  mkdir -p "$BROWSERARENA_RESULTS_DIR"
  # Seed reviewed historical data once; never overwrite a measured result.
  node -e 'require("node:fs").cpSync(process.argv[1],process.argv[2],{recursive:true,force:false,errorOnExist:false})' "$APP_DIR/seed-results" "$BROWSERARENA_RESULTS_DIR"
  cd "$APP_DIR/web"
  exec ./node_modules/.bin/next start --hostname 0.0.0.0 --port "${PORT:-3000}"
fi
exec node dist/cli.js --benchmark="${BENCHMARK:-hello-browser}" --provider="${PROVIDER:-}" --runs="${RUNS:-100}" --concurrency="${CONCURRENCY:-1}"
