#!/usr/bin/env bash
# Backup de DB (pg_dump formato custom) + archivos de storage.
# Uso: scripts/backup.sh [directorio_destino]   (default: ./backups)
# Programar en el cron del host, p.ej.:  0 3 * * * cd /ruta/deptos && scripts/backup.sh
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f .env ] && set -a && source .env && set +a

DESTINO_BASE="${1:-backups}"
STAMP="$(date +%Y%m%d-%H%M%S)"
DESTINO="$DESTINO_BASE/$STAMP"
mkdir -p "$DESTINO"

docker compose exec -T postgres pg_dump \
  -U "${POSTGRES_USER:-deptos}" -d "${POSTGRES_DB:-deptos}" -Fc \
  > "$DESTINO/db.dump"

if [ -d storage ]; then
  tar czf "$DESTINO/storage.tgz" storage
fi

echo "Backup OK → $DESTINO"
ls -lh "$DESTINO"

# Retención simple: conservar los últimos 14
ls -1dt "$DESTINO_BASE"/*/ 2>/dev/null | tail -n +15 | xargs -r rm -rf
