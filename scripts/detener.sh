#!/usr/bin/env bash
# Detiene Next.js, el worker y el contenedor de Postgres
set -euo pipefail
cd "$(dirname "$0")/.."

echo "=== detener deptos ==="

# 1. Next.js (proceso en puerto 3000)
if lsof -ti:3000 &>/dev/null; then
    echo "→ Deteniendo Next.js..."
    kill "$(lsof -ti:3000)" 2>/dev/null || true
    sleep 1
    echo "✓ Next.js detenido"
else
    echo "  Next.js no estaba corriendo"
fi

# 2. Worker (normalmente se apaga junto con iniciar.sh; esto cubre los huérfanos)
if pkill -f 'worker/index\.ts' 2>/dev/null; then
    echo "✓ Worker detenido"
fi

# 3. Postgres
estado=$(docker compose ps postgres --format '{{.State}}' 2>/dev/null || true)
if [ "$estado" = "running" ]; then
    echo "→ Deteniendo Postgres..."
    docker compose stop postgres
    echo "✓ Postgres detenido"
else
    echo "  Postgres no estaba corriendo"
fi

echo ""
echo "Todo apagado. Los datos siguen guardados."
sleep 2
