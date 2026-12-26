#!/usr/bin/env bash
# Arranca el sistema deptos: socket Podman → Postgres → worker → Next.js dev
set -euo pipefail
cd "$(dirname "$0")/.."

echo "=== deptos ==="

# 1. Podman socket (Docker en WSL)
if ! systemctl --user is-active --quiet podman.socket 2>/dev/null; then
    echo "→ Iniciando socket de Podman..."
    systemctl --user start podman.socket
fi

# 2. Postgres
estado=$(docker compose ps postgres --format '{{.State}}' 2>/dev/null || true)
if [ "$estado" != "running" ]; then
    echo "→ Iniciando Postgres..."
    docker compose up -d postgres
fi
echo -n "→ Esperando Postgres..."
until docker compose exec postgres pg_isready -U deptos -q 2>/dev/null; do
    echo -n "."
    sleep 1
done
echo " listo"

# 3. Worker (casilla cada 30 min, ciclo diario, alertas): vive mientras viva este
#    script. Proceso node directo (sin npm) para que el kill le llegue seguro.
WORKER_PID=""
if pgrep -f 'worker/index\.ts' >/dev/null; then
    echo "  El worker ya estaba corriendo"
else
    echo "→ Iniciando worker (lee la casilla de facturas)..."
    node --import tsx worker/index.ts &
    WORKER_PID=$!
fi
detener_worker() {
    if [ -n "$WORKER_PID" ]; then
        kill "$WORKER_PID" 2>/dev/null || true
    fi
}
trap detener_worker EXIT

# 4. Abrir browser automáticamente desde Windows
if grep -qi microsoft /proc/version 2>/dev/null; then
    (sleep 5 && powershell.exe -Command "Start-Process 'http://localhost:3000'" 2>/dev/null) &
fi

echo "→ http://localhost:3000  (Ctrl+C para detener)"
echo ""
npm run dev
