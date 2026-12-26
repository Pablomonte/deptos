# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Qué es este proyecto

Sistema a medida de administración de inmuebles en alquiler para un **propietario de pocas unidades**
(caso argentino: Aysa, ABL/AGIP, Edenor, seguro, expensas). Núcleo del dominio: *por inmueble,
obligaciones recurrentes con pagador, vencimiento, monto y comprobante* — eso que ni el SaaS local
ni el open-source existente modelan bien.

**Estado actual: greenfield.** No hay código todavía. El plan de diseño completo (auditado y aprobado)
es un documento local, no incluido en el repo.
Las fases 0-7 del plan definen el orden de construcción: MVP chico → alertas → ajustes →
**deploy temprano** → recién después ingesta de email y bot de Telegram.

## Decisiones firmes (no rediscutir sin pedido explícito del usuario)

- **Stack**: Next.js (App Router) + Prisma + PostgreSQL en Docker Compose autocontenido + worker node-cron.
- **Deploy**: solo local o VPS genérico. Auth: Auth.js con credenciales, usuarios sembrados (propietario/familiares).
  Inquilinos sin acceso hasta tener permisos cerrados.
- **Server Actions** para mutaciones; **Route Handlers** para uploads (validar tamaño/MIME) y webhooks.
- Montos `Decimal(14,2)` + campo `moneda` explícito en toda entidad con dinero; índices/coeficientes
  `Decimal(20,8)`. Nunca float. TZ `America/Argentina/Buenos_Aires`.

## Reglas de modelado del dominio (resultado de auditoría — respetar)

- **`pagador_operativo` ≠ `a_cargo_de`**: quién paga/presenta comprobante vs quién soporta el gasto.
  Ambos en ObligacionRecurrente, copiados como snapshot al Vencimiento.
- Vencimiento usa **`periodo_desde` + `periodo_hasta` + `periodo_label`** (no un string `periodo` ambiguo);
  idempotencia por UNIQUE(obligacion_id, periodo_desde).
- Servicios variables: `monto_esperado` **NULL** hasta recibir factura (nunca 0); `monto_facturado` aparte;
  la ingesta puede actualizar también `fecha_vencimiento` con el dato real.
- Estados separados, no mezclados: `estado_factura`, `estado_pago` (derivado de PagoAplicacion),
  `comprobante_estado` (NO_REQUIERE/PENDIENTE/PRESENTADO/VERIFICADO/RECHAZADO). "En mora" es derivado,
  no se persiste.
- Pagos: `Pago` (monto_total) + **`PagoAplicacion`** N:M — un pago puede cubrir alquiler + servicios juntos.
- `Archivo` con FKs explícitas (`pago_id?`/`vencimiento_id?`/`contrato_id?` + CHECK exactamente-uno),
  nunca polimórfico owner_tipo/owner_id. Storage privado, con checksum.
- Alerta: UNIQUE(ref_tipo, ref_id, tipo, **canal**) + `attempts`/`last_error`/`next_retry_at`.
- Contratos: no-solapamiento de VIGENTES por inmueble → **migración SQL manual con `btree_gist`**
  (Prisma no genera exclusion constraints).
- ABL dividido = dos ObligacionRecurrente sobre la misma CuentaServicio (IMPUESTO_INMOBILIARIO vs ABL),
  sin caso especial en código.
- Ajustes de alquiler: cálculo automático pero **confirmación humana obligatoria** antes de aplicar;
  solo afecta vencimientos futuros impagos. `montoAnterior` es DERIVADO: corregir
  `montoAlquilerInicial` recalcula TODAS las propuestas desde el nuevo inicial
  (`recalcularAjustesDesdeInicial`) — ICL/IPC recomputan con su coeficiente, MANUAL respeta el monto
  fijado; las APLICADAS siguen aplicadas y reescriben sus alquileres futuros impagos.
- Seguros: NO hay modelo de póliza; es una CuentaServicio (proveedor=SEGURO, identificador=nº póliza,
  nombreProveedor=aseguradora, `fechaRenovacionPoliza`) + ObligacionRecurrente (SEGURO_*, FIJO, MENSUAL).
- "Eliminar" entidades con historial = DESACTIVAR (soft); el borrado físico solo procede sin
  relaciones (src/domain/entidades.ts). Editar una obligación afecta SOLO materializaciones futuras.
- Ingestas: las DESCARTADAS pueden recuperarse o borrarse definitivamente; las PROCESADAS nunca se
  borran (historial contable). `analizarCandidatos` pre-filtra la asignación manual por cuenta.
- Ingesta automática: la factura va al período que abarca el MES de su vencimiento, nunca al
  pendiente más viejo; si no existe o ya está facturado con otros datos → REVISION. Un aviso
  repetido (mismo monto y fecha) se vincula a la factura existente.
- Avisos sin importe (Edenor nunca lo manda): se reconoce la cuenta por número o por domicilio
  inequívoco, se corrige `fecha_vencimiento` y quedan en REVISION con `vencimientoSugeridoId` en el
  payload; el monto NUNCA se inventa. Dos fechas distintas en el mismo mes son dos facturas.
  La clasificación de la cola (`clasificarIngesta`) solo agrupa la vista: nada se descarta solo.
- Worker: locks (advisory lock de Postgres), tabla JobRun, retries, dedupe. Horizonte de materialización
  configurable por periodicidad (mensual 2-3 meses, anual 13).

## Datos externos (validados 2026-06-03, sin auth)

- **ICL diario**: `GET https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/40?desde=...&hasta=...`
- **IPC mensual**: `GET https://apis.datos.gob.ar/series/api/series/?ids=148.3_INIVELNAL_DICI_M_26`
- Ingesta de facturas (fase 6): casilla de email dedicada; **parser local por proveedor primero,
  LLM (Claude Haiku, structured output) solo como fallback**; cola de revisión obligatoria para dudosos,
  idempotencia por `message_id`.

## Comandos

- `docker compose up -d postgres` — levanta la DB de dev (puerto 5432, credenciales en `.env`)
- `npm run dev` — Next.js en dev (http://localhost:3000)
- `npx prisma migrate dev` — crear/aplicar migraciones (genera el cliente)
- `npx prisma db seed` — seed idempotente (usuario, inmueble, contrato, obligaciones de ejemplo)
- `npx tsc --noEmit` — type-check; `npm run lint` — ESLint; `npm run build` — build de producción
- `npm run worker` — worker node-cron (07:00 ciclo diario; cada 15min envío de alertas);
  `npm run worker:once` — una pasada y sale. Canales según env (SMTP_*/TELEGRAM_*); sin config
  no genera alertas (los jobs usan advisory locks transaccionales + JobRun)

## Deploy local (Fase 5)

- `docker compose --profile app up -d --build` — stack completo: postgres + migrate (one-shot
  `migrate deploy`) + app (:3000, `AUTH_TRUST_HOST` para LAN) + worker. El perfil `app` mantiene
  el flujo dev intacto (`docker compose up -d postgres` levanta solo la DB).
- Storage bind-mount `./storage` → `/data/storage`. La app y el worker COMPARTEN imagen
  (Dockerfile único; el worker corre `npm run worker`).
- `scripts/backup.sh` — pg_dump -Fc + tar de storage a `backups/` (retiene 14); programar en
  cron del host. `scripts/restore.sh <dir> [db_destino]` — con db_destino hace test de restore
  sin tocar la DB real; sin él PISA la base (pide confirmación). Test de restore verificado.

## Tests (spec-driven — obligatorio)

El desarrollo es spec-driven: `tests/**/*.spec.ts` son la especificación ejecutable de las reglas
de dominio. NUNCA agregar lógica de dominio sin spec primero. `npm test` corre contra una DB de
test aislada (`deptos_test`, creada/migrada por `tests/global-setup.ts`); requiere el Postgres
del compose levantado. Suite serializada (`fileParallelism: false`) por los TRUNCATE compartidos.

## Auth y usuarios

Auth.js v5 (JWT) con credenciales contra la tabla Usuario (bcrypt). La protección de rutas vive en
`src/proxy.ts` (Next 16 renombró middleware→proxy; el archivo DEBE llamarse proxy.ts y usar default
export). `src/auth.config.ts` es edge-safe (sin Prisma); Credentials se inyecta solo en `src/auth.ts`.
Usuario de dev (seed): `propietario@example.com` / `cambiame123` (override con SEED_USER_EMAIL/PASSWORD).

## Notas técnicas (Prisma 7 / Next 16)

- Prisma 7 con generador `prisma-client` → cliente generado en `src/generated/prisma/` (gitignoreado);
  requiere **driver adapter**: `new PrismaClient({ adapter: new PrismaPg({ connectionString }) })`.
  Usar siempre el singleton `src/lib/db.ts`. Config en `prisma.config.ts` (no en package.json).
- La migración inicial incluye SQL manual al final (btree_gist, exclusion constraint de contratos
  VIGENTES, CHECK exactamente-un-dueño en Archivo, CHECKs de montos positivos). Si se hace
  `migrate reset`, todo se re-aplica solo; NO recrear estos constraints en migraciones nuevas.
- El compose levanta solo `postgres` en dev; `app` y `worker` se agregan en Fase 5 (deploy).
