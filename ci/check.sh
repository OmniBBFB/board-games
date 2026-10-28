#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm run check
npm test
if [[ " ${*} " == *" --ui "* ]]; then
  npm run test:demo
  npm run test:ui
fi
if [[ " ${*} " == *" --image "* ]]; then
  docker build --tag acquire:check .
fi
