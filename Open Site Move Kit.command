#!/bin/zsh
set -e
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v npm >/dev/null || ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(+(a<24||a===24&&b<14))'; then
  echo 'Install Node.js 24.14 or newer from nodejs.org, then open this file again.'
  exit 1
fi
if ! test -d node_modules; then npm ci; fi
npm run build
OPEN_BROWSER=1 npm start
