#!/usr/bin/env bash
# Fills a freshly created Play app in one pass: contact details, listing text,
# images, then the first bundle on the internal track.
# Usage: tools/play-launch.sh [bundle.aab]
set -euo pipefail
cd "$(dirname "$0")/.."

AAB=${1:-/workspace/artifacts/fixphone-2.2.6-v13.aab}
ASSETS=${ASSETS:-/workspace/artifacts/play-assets}
export PLAY_SA_KEY=${PLAY_SA_KEY:-/workspace/keys/play-sa.json}

[ -f "$AAB" ] || { echo "no bundle at $AAB"; exit 1; }

python3 tools/playctl.py details \
  --email Www.hmzhh123.com@gmail.com \
  --website https://fixphone-gate.hmzzhproxy29127.workers.dev/
python3 tools/playctl.py text \
  --title "تيكو فون — صيانة الهواتف" \
  --short "مخططات صيانة الهواتف وفحوصات الأعطال وتوافقات قطع الغيار في مرجع واحد." \
  --full-file tools/play-listing-ar.txt
python3 tools/playctl.py images --dir "$ASSETS"
python3 tools/playctl.py bundle "$AAB" --track internal \
  --name "الإصدار الأول للمختبرين" --notes-lang ar \
  --notes "أول إصدار للمراجعة الداخلية: بحث الموديلات، المخططات، الفحوصات، وتوافقات القطع."
python3 tools/playctl.py status
