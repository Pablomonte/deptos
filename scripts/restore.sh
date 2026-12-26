#!/usr/bin/env bash
# Restaura un backup. Uso:
#   scripts/restore.sh backups/20260603-120000              # restaura sobre la DB real (PIDE CONFIRMACIÓN)
#   scripts/restore.sh backups/20260603-120000 deptos_verif # restaura en otra DB (test de restore)
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f .env ] && set -a && source .env && set +a

ORIGEN="${1:?Uso: restore.sh <dir_backup> [db_destino]}"
DB_USER="${POSTGRES_USER:-deptos}"
DB_REAL="${POSTGRES_DB:-deptos}"
DB_DESTINO="${2:-$DB_REAL}"

[ -f "$ORIGEN/db.dump" ] || { echo "No existe $ORIGEN/db.dump"; exit 1; }

if [ "$DB_DESTINO" = "$DB_REAL" ]; then
  read -rp "⚠️  Vas a PISAR la base '$DB_REAL'. Escribí 'si' para continuar: " ok
  [ "$ok" = "si" ] || { echo "Abortado."; exit 1; }
fi

docker compose exec -T postgres psql -U "$DB_USER" -d postgres -v ON_ERROR_STOP=1 \
  -c "DROP DATABASE IF EXISTS \"$DB_DESTINO\";" \
  -c "CREATE DATABASE \"$DB_DESTINO\";"

docker compose exec -T postgres pg_restore \
  -U "$DB_USER" -d "$DB_DESTINO" --no-owner < "$ORIGEN/db.dump"

if [ -f "$ORIGEN/storage.tgz" ] && [ "$DB_DESTINO" = "$DB_REAL" ]; then
  tar xzf "$ORIGEN/storage.tgz"
  echo "Storage restaurado."
fi

echo "Restore OK → DB '$DB_DESTINO'"
