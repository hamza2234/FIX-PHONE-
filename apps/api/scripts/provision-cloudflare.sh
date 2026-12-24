#!/usr/bin/env bash
# Creates the isolated PhoneX resources and prints the ids to paste into
# wrangler.prod.jsonc. It only creates new resources: it never lists, reads or
# modifies anything that already exists in the account.
set -euo pipefail

: "${CLOUDFLARE_API_TOKEN:?set CLOUDFLARE_API_TOKEN first}"
: "${CLOUDFLARE_ACCOUNT_ID:?set CLOUDFLARE_ACCOUNT_ID first}"

echo "==> creating D1 phonex-gate-db"
npx wrangler d1 create phonex-gate-db --config wrangler.prod.jsonc || true

echo "==> creating R2 phonex-gate-content"
npx wrangler r2 bucket create phonex-gate-content || true

echo
echo "Copy the database_id printed above into wrangler.prod.jsonc, then run:"
echo "  npx wrangler d1 migrations apply phonex-gate-db --remote --config wrangler.prod.jsonc"
echo "  npx wrangler deploy --config wrangler.prod.jsonc"
