# Replicar la instancia en otra máquina (Windows con WSL2)

Todo corre **dentro de WSL2** (Ubuntu) con Docker Desktop. No usar Windows nativo para
Prisma/Postgres/scripts/storage: WSL2 evita problemas de paths, permisos y line-endings.

## Qué llevar de la máquina vieja (3 cosas)

1. **El repo**: se clona de GitHub (no hace falta copiarlo).
2. **`.env` completo** — es EL archivo de secretos (AUTH_SECRET, POSTGRES_*, IMAP_USER/PASS
   = App Password de Gmail, TELEGRAM_*/SMTP_* cuando existan). Copiarlo a mano (USB/scp);
   nunca está en git.
3. **El último backup**: carpeta `backups/<fecha>/` (contiene `db.dump` + `storage.tgz`).
   Generarlo fresco antes de migrar: `scripts/backup.sh`.

## Instalación (una vez)

1. Instalar **Docker Desktop for Windows** → Settings → habilitar **WSL2 backend**.
2. Microsoft Store → instalar **Ubuntu** → abrirla (crea usuario).
3. En Docker Desktop → Settings → Resources → WSL integration → habilitar para Ubuntu.
4. En la terminal de Ubuntu:
   ```bash
   sudo apt update && sudo apt install -y git
   git clone https://github.com/Pablomonte/deptos.git ~/deptos
   cd ~/deptos
   ```
   ⚠️ Trabajar SIEMPRE en el filesystem de WSL (`~/deptos`), **no** en `/mnt/c/...`
   (performance de Postgres/storage y permisos de scripts).

## Puesta en marcha

```bash
cd ~/deptos
# 1) copiar el .env (desde USB montado en /mnt/, o pegarlo con nano)
cp /mnt/c/Users/<vos>/Desktop/.env .env      # ejemplo si lo pasaste por el escritorio
# 2) copiar el backup
cp -r /mnt/c/Users/<vos>/Desktop/20260603-XXXXXX backups/

# 3) levantar la DB y restaurar
docker compose up -d postgres
scripts/restore.sh backups/20260603-XXXXXX    # pide confirmación: escribe "si"

# 4) stack completo (app + worker + migraciones)
docker compose --profile app up -d --build
```

App en http://localhost:3000 (mismo usuario y datos que la instancia original).

## Verificación post-restore

```bash
docker compose ps                                  # app/worker Up, migrate Exited (0)
docker compose logs worker | tail -5               # ciclo diario OK
docker compose exec postgres psql -U deptos -d deptos -c 'SELECT COUNT(*) FROM "Vencimiento";'
```
Login en la app y revisar Dashboard + /ingesta.

## Alternativa: modo liviano (Podman, sin perfil `app`)

`./scripts/iniciar.sh` levanta Postgres, el worker y la web en una sola ventana; al cerrarla
(o con Ctrl+C) se apagan la web y el worker. La casilla **solo se lee mientras esa ventana esté
abierta**. No combinarlo con el perfil `app`: habría dos workers.

Actualizar: cerrar la ventana y correr `git pull && npm install && npx prisma generate &&
npx prisma migrate deploy && ./scripts/iniciar.sh`.

## Regla de instancia ÚNICA activa

⚠️ Dos compus leyendo la misma casilla **se roban los mails**: la primera que los lee los marca
como leídos y la otra informa "0 nuevos", sin ningún error. Los contenedores del perfil `app`
vuelven a arrancar solos con la PC, así que en la que no se usa hay que apagarlos a mano.

La casilla de Gmail y los canales de alerta deben tener **UN solo worker activo**:

- **Si Windows reemplaza a la vieja**: en la vieja, `docker compose --profile app down`.
- **Si conviven** (espejo/prueba): en el `.env` del espejo dejar **vacíos**
  `IMAP_USER`, `IMAP_PASS`, `TELEGRAM_*`, `SMTP_*` → ese worker materializa y propone
  ajustes pero no lee la casilla ni envía alertas (se auto-deshabilitan sin config).

## Operación diaria

| Tarea | Comando (en Ubuntu/WSL) |
|---|---|
| Backup manual | `cd ~/deptos && scripts/backup.sh` |
| Backup automático | Task Scheduler de Windows → acción: `wsl.exe -e bash -lc "cd ~/deptos && scripts/backup.sh"` (diario, p.ej. 03:00) |
| Pasada manual del worker | `docker compose run --rm worker npm run worker:once` |
| Ver logs | `docker compose logs -f worker` |
| Actualizar a la última versión | `git pull && docker compose --profile app up -d --build` (las migraciones corren solas) |
| Test de restore (sin tocar datos) | `scripts/restore.sh backups/<fecha> deptos_verif` |

## Problemas conocidos

- **No entran facturas y no hay errores**: mirar "Última revisión" en `/ingesta`. Si está
  atrasada, el worker no corre; si es reciente y da siempre 0, otra compu está leyendo la casilla.
- **Docker no arranca al bootear**: Docker Desktop → Settings → General → "Start Docker
  Desktop when you sign in".
- **La PC se duerme** → el worker no corre: Configuración de energía → suspensión "Nunca".
  Si igual se suspende, al despertar recupera lo pendiente en uno o dos minutos.
- **Línea de comandos pide permisos sobre scripts**: `chmod +x scripts/*.sh`.
