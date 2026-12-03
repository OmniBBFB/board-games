#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm run check
npm test
python3 -m unittest discover -s test -p 'deployment_test.py'
if [[ " ${*} " == *" --ui "* ]]; then
  npm run test:demo
  npm run test:ui
  node tools/check-room-management.mjs
  npm run test:survive
  npm run test:survive:design
  npm run test:harbor
fi
if [[ " ${*} " == *" --image "* ]]; then
  docker build --tag acquire:check .
  python3 tools/check-image.py acquire:check
fi
