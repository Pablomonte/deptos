#!/usr/bin/env bash
# Deja el sistema A ESTRENAR: borra TODOS los datos de negocio y re-crea la DB
# desde las migraciones. Hace un backup previo automático por las dudas.
# Se conserva: el usuario de login (re-seed). Los índices ICL/IPC se
# re-sincronizan solos en el próximo ciclo del worker.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "⚠️  Esto BORRA todo: inmuebles, contratos, vencimientos, pagos, ingestas y storage."
read -rp "Escribí 'estrenar' para continuar: " ok
[ "$ok" = "estrenar" ] || { echo "Abortado."; exit 1; }

echo "— Backup previo de seguridad…"
scripts/backup.sh

echo "— Reset de la base (migraciones desde cero + seed solo-usuario)…"
npx prisma migrate reset --force

echo "— Seed (idempotente; demo únicamente con SEED_DEMO=1)…"
npx prisma db seed

echo "— Vaciando storage de comprobantes/facturas…"
rm -rf storage/* 2>/dev/null || true

echo
echo "✅ Sistema a estrenar. El worker repobla los índices en el próximo ciclo"
echo "   (o ahora mismo: npm run worker:once)."
