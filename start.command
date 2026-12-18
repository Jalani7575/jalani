#!/bin/bash
# Cerebrox Learning Academy (Mac / Linux): double-click to start.
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Install the LTS version from https://nodejs.org and run this again."
  open "https://nodejs.org" 2>/dev/null
  read -r -p "Press Enter to close."
  exit 1
fi
if [ ! -d node_modules/exceljs ]; then
  echo "Installing for the first time, please wait..."
  npm install --omit=dev --no-audit --no-fund || { read -r -p "Installation failed. Press Enter to close."; exit 1; }
fi
( sleep 1; open "http://localhost:3000" 2>/dev/null || xdg-open "http://localhost:3000" 2>/dev/null ) &
node server.js
