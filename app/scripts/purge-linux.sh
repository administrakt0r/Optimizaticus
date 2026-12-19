#!/usr/bin/env bash
set -euo pipefail

MODE="${1:-}"
DATA_DIR="${2:-${XDG_DATA_HOME:-$HOME/.local/share}/optimizaticus}"

echo "[Optimizaticus] Running complete Linux self-purge..."

# Remove desktop menu integration if installed
rm -f "${HOME}/.local/share/applications/optimizaticus.desktop"
rm -f "${HOME}/Desktop/Optimizaticus.desktop"

# Remove Electron userData, cache, and config directories
rm -rf "${HOME}/.config/Optimizaticus"
rm -rf "${HOME}/.config/optimizaticus"
rm -rf "${HOME}/.cache/Optimizaticus"
rm -rf "${HOME}/.cache/optimizaticus"

if [[ "$MODE" == "--wipe-backups" ]]; then
  rm -rf "$DATA_DIR"
  echo "[Optimizaticus] Wiped all Optimizaticus data including backups: $DATA_DIR"
else
  rm -rf "${DATA_DIR}/logs"
  echo "[Optimizaticus] Preserved backups in ${DATA_DIR}/backups; cleared logs and app state."
fi

echo "[Optimizaticus] Purge complete."
