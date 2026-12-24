#!/usr/bin/env bash
# One-shot deploy of the isolated Fix Phone stack.
# Requires: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID.
# Creates only new resources (fixphone-gate, fixphone-gate-db, fixphone-gate-content).
set -euo pipefail
cd "$(dirname "$0")/.."

: "${CLOUDFLARE_API_TOKEN:?missing CLOUDFLARE_API_TOKEN}"
: "${CLOUDFLARE_ACCOUNT_ID:?missing CLOUDFLARE_ACCOUNT_ID}"
export CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID
CONFIG=wrangler.prod.jsonc
WRANGLER=./node_modules/.bin/wrangler

echo "==> account check"
$WRANGLER whoami | sed -n '1,12p'

echo "==> D1"
D1_OUT=$($WRANGLER d1 create fixphone-gate-db --config "$CONFIG" 2>&1 || true)
echo "$D1_OUT"
D1_ID=$(printf '%s' "$D1_OUT" | grep -oE '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' | head -1)
if [ -z "$D1_ID" ]; then
  D1_ID=$($WRANGLER d1 list --json | python3 -c "import json,sys;print(next((d['uuid'] for d in json.load(sys.stdin) if d['name']=='fixphone-gate-db'),''))")
fi
[ -n "$D1_ID" ] || { echo "could not determine D1 id"; exit 1; }
python3 - "$D1_ID" <<'PY'
import pathlib, re, sys
p = pathlib.Path("wrangler.prod.jsonc"); s = p.read_text()
s = re.sub(r'"database_id": "[^"]*"', f'"database_id": "{sys.argv[1]}"', s)
p.write_text(s)
PY
echo "database_id=$D1_ID"

echo "==> R2"
$WRANGLER r2 bucket create fixphone-gate-content 2>&1 | tail -2 || true

echo "==> migrations"
$WRANGLER d1 migrations apply fixphone-gate-db --remote --config "$CONFIG"

echo "==> secrets"
put_secret() {
  local name=$1 value=$2
  printf '%s' "$value" | $WRANGLER secret put "$name" --config "$CONFIG" >/dev/null
  echo "  set $name"
}
put_secret BETTER_AUTH_SECRET "${BETTER_AUTH_SECRET:-$(openssl rand -base64 48)}"
put_secret CONTENT_KEK "${CONTENT_KEK:-$(openssl rand -base64 32)}"
put_secret INTERNAL_TOKEN "${INTERNAL_TOKEN:-$(openssl rand -hex 24)}"

echo "==> deploy"
DEPLOY_OUT=$($WRANGLER deploy --config "$CONFIG" 2>&1)
echo "$DEPLOY_OUT" | tail -5
URL=$(printf '%s' "$DEPLOY_OUT" | grep -oE 'https://[a-z0-9.-]+\.workers\.dev' | head -1)

if [ -n "$URL" ]; then
  echo "==> pin BETTER_AUTH_URL to $URL"
  python3 - "$URL" <<'PY'
import pathlib, re, sys
p = pathlib.Path("wrangler.prod.jsonc"); s = p.read_text()
s = re.sub(r'"BETTER_AUTH_URL": "[^"]*"', f'"BETTER_AUTH_URL": "{sys.argv[1]}"', s)
p.write_text(s)
PY
  $WRANGLER deploy --config "$CONFIG" >/dev/null
  echo
  echo "LIVE: $URL"
  echo "Next: sign up the first account, then promote it:"
  echo "  $WRANGLER d1 execute fixphone-gate-db --remote --config $CONFIG \\"
  echo "    --command \"UPDATE user SET role='owner' WHERE email='you@example.com'\""
else
  echo "deploy finished but the URL was not detected; check the output above"
fi
