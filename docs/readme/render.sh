#!/usr/bin/env bash
# Renders banner.html to banner.png at 2560x1040 (1280x520 at 2x) with headless Chrome.
set -euo pipefail
cd "$(dirname "$0")"
google-chrome --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=2 \
  --default-background-color=00000000 --window-size=1280,520 --virtual-time-budget=5000 \
  --allow-file-access-from-files --screenshot="$PWD/banner.png" "file://$PWD/banner.html"
echo "wrote $PWD/banner.png"
