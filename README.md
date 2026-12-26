# Deptos

Sistema a medida de administración de inmuebles en alquiler para propietario de pocas unidades
(caso argentino: Aysa, ABL/AGIP, Edenor, Metrogas, seguro, expensas).

**Núcleo del dominio**: por inmueble, obligaciones recurrentes con *quién paga* (`pagador_operativo`)
y *quién soporta el gasto* (`a_cargo_de`), vencimiento, monto y comprobante — lo que ni el SaaS
inmobiliario ni el open-source existente modelan bien.

## Qué hace

- **Vencimientos**: materialización automática por período (mensual/bimestral/…/anual) desde
  plantillas de obligaciones; estados separados de factura, pago y comprobante; mora derivada.
- **Pagos**: un pago puede cubrir varios vencimientos (alquiler + servicios juntos); comprobantes
  con verificación del propietario; storage privado con checksum.
- **Alertas**: worker con cron (vencimiento próximo, vencido, factura/comprobante faltante) por
  Email y Telegram, con retries/backoff y descarte si la condición ya no vale.
- **Ajustes de alquiler**: índices ICL (BCRA) e IPC (INDEC) sincronizados de las APIs públicas;
  propuesta automática en cada hito del contrato, refrescada hasta que el humano la confirma;
  solo afecta vencimientos futuros impagos.
- **Ingesta de facturas**: casilla de email dedicada (IMAP); parser local por proveedor (PDF,
  cuerpo HTML o texto, incluso reenvíos); lo que matchea se factura solo, lo dudoso va a una
  cola de revisión — nada se pierde en silencio. Permite además cargar facturas de períodos
  vencidos creando el vencimiento al momento.
- **Reportes**: resumen mensual por inmueble separando a-cargo-de (liquidación de gastos
  adelantados por el propietario), deuda por contrato.

**Guía de uso paso a paso**: [`docs/MANUAL.md`](docs/MANUAL.md).

## Stack

Next.js 16 (App Router, Server Actions) · Prisma 7 + PostgreSQL 17 · Auth.js v5 (credenciales) ·
worker node-cron con advisory locks · Docker Compose autocontenido · Vitest (spec-driven:
`tests/**/*.spec.ts` son la especificación ejecutable del dominio).

## Puesta en marcha (desarrollo)

```bash
cp .env.example .env          # completar AUTH_SECRET (openssl rand -base64 32) y POSTGRES_PASSWORD
docker compose up -d postgres
npx prisma migrate dev && npx prisma db seed
npm run dev                   # http://localhost:3000
npm test                      # specs de dominio contra una DB de test aislada
```

Usuario inicial del seed: `propietario@example.com` / `cambiame123` (override con
`SEED_USER_EMAIL` / `SEED_USER_PASSWORD`). Datos de ejemplo: `SEED_DEMO=1 npx prisma db seed`.

Atajos para el día a día (WSL + Podman):

```bash
./scripts/iniciar.sh          # Postgres + worker + Next.js dev en un comando
./scripts/detener.sh          # apaga Next.js, worker y Postgres (conserva los datos)
```

### Configuración opcional

- **Ingesta de facturas**: casilla de email dedicada en `IMAP_USER` / `IMAP_PASS`
  (Gmail requiere 2FA + App Password). Sin esto, la ingesta queda inactiva.
- **Alertas**: bot de Telegram (`TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID`) y/o SMTP (`SMTP_*`).
  Sin canales configurados, el worker no genera alertas.

Todas las variables están documentadas en [`.env.example`](.env.example).

## Seguridad

- Login con rate-limit persistente (bloqueo temporal tras varios fallos).
- Uploads validados por contenido (magic bytes); storage privado servido solo a usuarios
  autenticados.
- El deploy local es **HTTP plano**: apto para LAN doméstica. Para exponer a internet hace falta
  un reverse proxy con TLS (p. ej. Caddy) — no lo expongas sin eso.

## Deploy local / VPS

```bash
docker compose --profile app up -d --build   # postgres + migraciones + app + worker
./scripts/backup.sh                           # pg_dump + storage (programar en cron del host)
./scripts/restore.sh backups/<fecha> [db]     # restore (con db alternativa = test de restore)
npx tsx scripts/limpiar-ejemplos.ts --si      # borra el árbol demo del seed (quirúrgico)
./scripts/estrenar.sh                         # reset TOTAL (backup previo automático; pide confirmación)
```

El worker (`npm run worker`) corre el ciclo diario, la ingesta de la casilla y el envío de
alertas; debe haber **una sola instancia** activa por base (usa advisory locks).

Replicar la instancia en otra máquina (Windows + WSL2, backup/restore, regla de worker único y
checklist operativo): ver [`docs/REPLICAR-WINDOWS.md`](docs/REPLICAR-WINDOWS.md).

Arquitectura, reglas de dominio y comandos en detalle: [`CLAUDE.md`](CLAUDE.md).

## Licencia

Software libre bajo [GNU AGPL v3 o posterior](LICENSE). Podés usarlo, modificarlo y distribuirlo; si lo
distribuís o lo ofrecés como servicio por red con cambios, tenés que publicar esos cambios bajo la
misma licencia. Se entrega **sin garantía**.

Copyright (C) 2026 Pablomonte
