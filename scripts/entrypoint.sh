#!/bin/sh
set -e

echo "→ Inkquisitor — container start"

# ── 1. Apply Prisma migrations (idempotent) ──
# Runs the CLI already in the image (`prisma` is a production dependency),
# never `npx`, which would fetch a second copy from the registry. The CLI reads
# DIRECT_DATABASE_URL (or DATABASE_URL) through prisma.config.ts.
#
# MIGRATE_ON_START=0 skips it: the deployed stack (deploy/docker-compose.prod.yml,
# 7.4) runs `prisma migrate deploy` ONCE, as its own `migrate` service, before
# the new web tier starts (deploy/apply.sh), so a web container's restart never
# migrates. Anything else (unset or 1) migrates here, as before.
if [ "${MIGRATE_ON_START:-1}" = "0" ]; then
  echo "→ MIGRATE_ON_START=0: migrations are run by the deployment, not here"
else
  echo "→ Applying database migrations..."
  ./node_modules/.bin/prisma migrate deploy
  echo "✓ Migrations applied"
fi

# ── 2. Start the server ──
# `exec` hands PID 1 to Next so it receives SIGTERM directly.
echo "→ Starting Next.js..."
exec ./node_modules/.bin/next start
