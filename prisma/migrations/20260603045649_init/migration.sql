-- CreateEnum
CREATE TYPE "TipoInmueble" AS ENUM ('DEPARTAMENTO', 'CASA', 'LOCAL', 'COCHERA', 'OTRO');

-- CreateEnum
CREATE TYPE "Proveedor" AS ENUM ('AYSA', 'EDENOR', 'EDESUR', 'METROGAS', 'ABL_AGIP', 'EXPENSAS', 'SEGURO', 'INTERNET', 'OTRO');

-- CreateEnum
CREATE TYPE "TipoInquilino" AS ENUM ('PERSONA', 'EMPRESA');

-- CreateEnum
CREATE TYPE "DestinoContrato" AS ENUM ('VIVIENDA', 'COMERCIAL', 'TEMPORARIO');

-- CreateEnum
CREATE TYPE "RegimenNormativo" AS ENUM ('PRE_DNU_70_2023', 'POST_DNU_70_2023');

-- CreateEnum
CREATE TYPE "Moneda" AS ENUM ('ARS', 'USD');

-- CreateEnum
CREATE TYPE "EstadoContrato" AS ENUM ('BORRADOR', 'VIGENTE', 'FINALIZADO', 'RESCINDIDO');

-- CreateEnum
CREATE TYPE "RolContratoInquilino" AS ENUM ('TITULAR', 'COLOCATARIO', 'GARANTE');

-- CreateEnum
CREATE TYPE "TipoObligacion" AS ENUM ('ALQUILER', 'AYSA', 'EDENOR', 'EDESUR', 'METROGAS', 'GAS', 'ABL', 'IMPUESTO_INMOBILIARIO', 'EXPENSAS', 'SEGURO_CAUCION', 'SEGURO_INCENDIO', 'INTERNET', 'OTRO');

-- CreateEnum
CREATE TYPE "Parte" AS ENUM ('PROPIETARIO', 'INQUILINO');

-- CreateEnum
CREATE TYPE "MontoTipo" AS ENUM ('FIJO', 'VARIABLE');

-- CreateEnum
CREATE TYPE "Periodicidad" AS ENUM ('MENSUAL', 'BIMESTRAL', 'TRIMESTRAL', 'SEMESTRAL', 'ANUAL');

-- CreateEnum
CREATE TYPE "EstadoFactura" AS ENUM ('FACTURA_PENDIENTE', 'FACTURADO', 'NO_APLICA');

-- CreateEnum
CREATE TYPE "EstadoPago" AS ENUM ('SIN_PAGOS', 'PARCIAL', 'PAGADO', 'ANULADO');

-- CreateEnum
CREATE TYPE "ComprobanteEstado" AS ENUM ('NO_REQUIERE', 'PENDIENTE', 'PRESENTADO', 'VERIFICADO', 'RECHAZADO');

-- CreateEnum
CREATE TYPE "MedioPago" AS ENUM ('TRANSFERENCIA', 'EFECTIVO', 'MERCADO_PAGO', 'DEBITO_AUTOMATICO', 'OTRO');

-- CreateEnum
CREATE TYPE "TipoArchivo" AS ENUM ('COMPROBANTE_PAGO', 'FACTURA', 'CONTRATO_PDF', 'OTRO');

-- CreateEnum
CREATE TYPE "IndiceAjuste" AS ENUM ('ICL', 'IPC', 'MANUAL', 'NINGUNO');

-- CreateEnum
CREATE TYPE "TipoIndice" AS ENUM ('ICL', 'IPC');

-- CreateEnum
CREATE TYPE "TipoAlerta" AS ENUM ('VENCIMIENTO_PROXIMO', 'VENCIDO', 'COMPROBANTE_FALTANTE', 'FACTURA_FALTANTE', 'AJUSTE_PROXIMO');

-- CreateEnum
CREATE TYPE "AlertaRefTipo" AS ENUM ('VENCIMIENTO', 'AJUSTE', 'CONTRATO');

-- CreateEnum
CREATE TYPE "CanalAlerta" AS ENUM ('IN_APP', 'EMAIL', 'TELEGRAM');

-- CreateEnum
CREATE TYPE "EstadoAlerta" AS ENUM ('PENDIENTE', 'ENVIADA', 'DESCARTADA');

-- CreateEnum
CREATE TYPE "EstadoJobRun" AS ENUM ('RUNNING', 'OK', 'ERROR');

-- CreateEnum
CREATE TYPE "RolUsuario" AS ENUM ('PROPIETARIO', 'FAMILIAR');

-- CreateTable
CREATE TABLE "Usuario" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "rol" "RolUsuario" NOT NULL DEFAULT 'FAMILIAR',
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Usuario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Inmueble" (
    "id" TEXT NOT NULL,
    "alias" TEXT NOT NULL,
    "direccion" TEXT NOT NULL,
    "localidad" TEXT,
    "provincia" TEXT,
    "tipo" "TipoInmueble" NOT NULL DEFAULT 'DEPARTAMENTO',
    "partidaInmobiliaria" TEXT,
    "notas" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Inmueble_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CuentaServicio" (
    "id" TEXT NOT NULL,
    "inmuebleId" TEXT NOT NULL,
    "proveedor" "Proveedor" NOT NULL,
    "nombreProveedor" TEXT,
    "identificador" TEXT NOT NULL,
    "titular" TEXT,
    "notas" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CuentaServicio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Inquilino" (
    "id" TEXT NOT NULL,
    "tipo" "TipoInquilino" NOT NULL DEFAULT 'PERSONA',
    "nombre" TEXT NOT NULL,
    "cuitCuil" TEXT,
    "dni" TEXT,
    "email" TEXT,
    "telefono" TEXT,
    "notas" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Inquilino_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Contrato" (
    "id" TEXT NOT NULL,
    "inmuebleId" TEXT NOT NULL,
    "fechaFirma" DATE NOT NULL,
    "fechaInicio" DATE NOT NULL,
    "fechaFin" DATE NOT NULL,
    "destino" "DestinoContrato" NOT NULL DEFAULT 'VIVIENDA',
    "regimenNormativo" "RegimenNormativo" NOT NULL DEFAULT 'POST_DNU_70_2023',
    "monedaAlquiler" "Moneda" NOT NULL DEFAULT 'ARS',
    "montoAlquilerInicial" DECIMAL(14,2) NOT NULL,
    "diaVencimientoAlquiler" INTEGER NOT NULL,
    "periodicidadAjusteMeses" INTEGER,
    "fechaBaseAjuste" DATE,
    "indicePactado" "IndiceAjuste" NOT NULL DEFAULT 'NINGUNO',
    "indiceFallback" "IndiceAjuste",
    "depositoGarantia" DECIMAL(14,2),
    "depositoMoneda" "Moneda",
    "estado" "EstadoContrato" NOT NULL DEFAULT 'BORRADOR',
    "notas" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Contrato_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContratoInquilino" (
    "contratoId" TEXT NOT NULL,
    "inquilinoId" TEXT NOT NULL,
    "rol" "RolContratoInquilino" NOT NULL DEFAULT 'TITULAR',

    CONSTRAINT "ContratoInquilino_pkey" PRIMARY KEY ("contratoId","inquilinoId")
);

-- CreateTable
CREATE TABLE "ObligacionRecurrente" (
    "id" TEXT NOT NULL,
    "contratoId" TEXT NOT NULL,
    "cuentaServicioId" TEXT,
    "tipo" "TipoObligacion" NOT NULL,
    "descripcion" TEXT,
    "pagadorOperativo" "Parte" NOT NULL,
    "aCargoDe" "Parte" NOT NULL,
    "requiereComprobante" BOOLEAN NOT NULL DEFAULT false,
    "montoTipo" "MontoTipo" NOT NULL,
    "moneda" "Moneda" NOT NULL DEFAULT 'ARS',
    "montoEstimado" DECIMAL(14,2),
    "debitoAutomatico" BOOLEAN NOT NULL DEFAULT false,
    "periodicidad" "Periodicidad" NOT NULL,
    "diaVencimiento" INTEGER,
    "diasAlertaPrevia" INTEGER NOT NULL DEFAULT 5,
    "activa" BOOLEAN NOT NULL DEFAULT true,
    "vigenteDesde" DATE,
    "vigenteHasta" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ObligacionRecurrente_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vencimiento" (
    "id" TEXT NOT NULL,
    "obligacionId" TEXT NOT NULL,
    "contratoId" TEXT NOT NULL,
    "periodoDesde" DATE NOT NULL,
    "periodoHasta" DATE NOT NULL,
    "periodoLabel" TEXT NOT NULL,
    "fechaVencimiento" DATE NOT NULL,
    "moneda" "Moneda" NOT NULL,
    "montoEsperado" DECIMAL(14,2),
    "montoFacturado" DECIMAL(14,2),
    "facturaRecibida" BOOLEAN NOT NULL DEFAULT false,
    "pagadorOperativo" "Parte" NOT NULL,
    "aCargoDe" "Parte" NOT NULL,
    "requiereComprobante" BOOLEAN NOT NULL,
    "estadoFactura" "EstadoFactura" NOT NULL,
    "estadoPago" "EstadoPago" NOT NULL DEFAULT 'SIN_PAGOS',
    "comprobanteEstado" "ComprobanteEstado" NOT NULL DEFAULT 'NO_REQUIERE',
    "anulacionMotivo" TEXT,
    "notas" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Vencimiento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Pago" (
    "id" TEXT NOT NULL,
    "fecha" DATE NOT NULL,
    "moneda" "Moneda" NOT NULL,
    "montoTotal" DECIMAL(14,2) NOT NULL,
    "medio" "MedioPago" NOT NULL,
    "pagadoPor" "Parte" NOT NULL,
    "referencia" TEXT,
    "notas" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Pago_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PagoAplicacion" (
    "id" TEXT NOT NULL,
    "pagoId" TEXT NOT NULL,
    "vencimientoId" TEXT NOT NULL,
    "moneda" "Moneda" NOT NULL,
    "monto" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "PagoAplicacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Archivo" (
    "id" TEXT NOT NULL,
    "tipo" "TipoArchivo" NOT NULL,
    "pagoId" TEXT,
    "vencimientoId" TEXT,
    "contratoId" TEXT,
    "nombreOriginal" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "tamanoBytes" INTEGER NOT NULL,
    "checksum" TEXT NOT NULL,
    "storagePath" TEXT NOT NULL,
    "subidoPorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Archivo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AjusteAlquiler" (
    "id" TEXT NOT NULL,
    "contratoId" TEXT NOT NULL,
    "fechaEfectiva" DATE NOT NULL,
    "periodoDesde" DATE NOT NULL,
    "moneda" "Moneda" NOT NULL,
    "indiceUsado" "IndiceAjuste" NOT NULL,
    "coeficiente" DECIMAL(20,8),
    "montoAnterior" DECIMAL(14,2) NOT NULL,
    "montoNuevo" DECIMAL(14,2) NOT NULL,
    "aplicado" BOOLEAN NOT NULL DEFAULT false,
    "notas" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AjusteAlquiler_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Alerta" (
    "id" TEXT NOT NULL,
    "refTipo" "AlertaRefTipo" NOT NULL,
    "refId" TEXT NOT NULL,
    "tipo" "TipoAlerta" NOT NULL,
    "canal" "CanalAlerta" NOT NULL,
    "fechaProgramada" DATE NOT NULL,
    "estado" "EstadoAlerta" NOT NULL DEFAULT 'PENDIENTE',
    "mensaje" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "nextRetryAt" TIMESTAMP(3),
    "enviadaAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Alerta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ValorIndice" (
    "id" TEXT NOT NULL,
    "indice" "TipoIndice" NOT NULL,
    "fecha" DATE NOT NULL,
    "valor" DECIMAL(20,8) NOT NULL,

    CONSTRAINT "ValorIndice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobRun" (
    "id" TEXT NOT NULL,
    "job" TEXT NOT NULL,
    "inicio" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fin" TIMESTAMP(3),
    "estado" "EstadoJobRun" NOT NULL DEFAULT 'RUNNING',
    "error" TEXT,
    "metricas" JSONB,

    CONSTRAINT "JobRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Usuario_email_key" ON "Usuario"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Inmueble_alias_key" ON "Inmueble"("alias");

-- CreateIndex
CREATE UNIQUE INDEX "CuentaServicio_inmuebleId_proveedor_identificador_key" ON "CuentaServicio"("inmuebleId", "proveedor", "identificador");

-- CreateIndex
CREATE INDEX "Contrato_inmuebleId_estado_idx" ON "Contrato"("inmuebleId", "estado");

-- CreateIndex
CREATE INDEX "Vencimiento_contratoId_fechaVencimiento_idx" ON "Vencimiento"("contratoId", "fechaVencimiento");

-- CreateIndex
CREATE INDEX "Vencimiento_estadoPago_fechaVencimiento_idx" ON "Vencimiento"("estadoPago", "fechaVencimiento");

-- CreateIndex
CREATE UNIQUE INDEX "Vencimiento_obligacionId_periodoDesde_key" ON "Vencimiento"("obligacionId", "periodoDesde");

-- CreateIndex
CREATE UNIQUE INDEX "PagoAplicacion_pagoId_vencimientoId_key" ON "PagoAplicacion"("pagoId", "vencimientoId");

-- CreateIndex
CREATE UNIQUE INDEX "Archivo_storagePath_key" ON "Archivo"("storagePath");

-- CreateIndex
CREATE UNIQUE INDEX "AjusteAlquiler_contratoId_periodoDesde_key" ON "AjusteAlquiler"("contratoId", "periodoDesde");

-- CreateIndex
CREATE INDEX "Alerta_estado_fechaProgramada_idx" ON "Alerta"("estado", "fechaProgramada");

-- CreateIndex
CREATE UNIQUE INDEX "Alerta_refTipo_refId_tipo_canal_key" ON "Alerta"("refTipo", "refId", "tipo", "canal");

-- CreateIndex
CREATE UNIQUE INDEX "ValorIndice_indice_fecha_key" ON "ValorIndice"("indice", "fecha");

-- CreateIndex
CREATE INDEX "JobRun_job_inicio_idx" ON "JobRun"("job", "inicio");

-- AddForeignKey
ALTER TABLE "CuentaServicio" ADD CONSTRAINT "CuentaServicio_inmuebleId_fkey" FOREIGN KEY ("inmuebleId") REFERENCES "Inmueble"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contrato" ADD CONSTRAINT "Contrato_inmuebleId_fkey" FOREIGN KEY ("inmuebleId") REFERENCES "Inmueble"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContratoInquilino" ADD CONSTRAINT "ContratoInquilino_contratoId_fkey" FOREIGN KEY ("contratoId") REFERENCES "Contrato"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContratoInquilino" ADD CONSTRAINT "ContratoInquilino_inquilinoId_fkey" FOREIGN KEY ("inquilinoId") REFERENCES "Inquilino"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ObligacionRecurrente" ADD CONSTRAINT "ObligacionRecurrente_contratoId_fkey" FOREIGN KEY ("contratoId") REFERENCES "Contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ObligacionRecurrente" ADD CONSTRAINT "ObligacionRecurrente_cuentaServicioId_fkey" FOREIGN KEY ("cuentaServicioId") REFERENCES "CuentaServicio"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vencimiento" ADD CONSTRAINT "Vencimiento_obligacionId_fkey" FOREIGN KEY ("obligacionId") REFERENCES "ObligacionRecurrente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vencimiento" ADD CONSTRAINT "Vencimiento_contratoId_fkey" FOREIGN KEY ("contratoId") REFERENCES "Contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PagoAplicacion" ADD CONSTRAINT "PagoAplicacion_pagoId_fkey" FOREIGN KEY ("pagoId") REFERENCES "Pago"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PagoAplicacion" ADD CONSTRAINT "PagoAplicacion_vencimientoId_fkey" FOREIGN KEY ("vencimientoId") REFERENCES "Vencimiento"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Archivo" ADD CONSTRAINT "Archivo_pagoId_fkey" FOREIGN KEY ("pagoId") REFERENCES "Pago"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Archivo" ADD CONSTRAINT "Archivo_vencimientoId_fkey" FOREIGN KEY ("vencimientoId") REFERENCES "Vencimiento"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Archivo" ADD CONSTRAINT "Archivo_contratoId_fkey" FOREIGN KEY ("contratoId") REFERENCES "Contrato"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Archivo" ADD CONSTRAINT "Archivo_subidoPorId_fkey" FOREIGN KEY ("subidoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AjusteAlquiler" ADD CONSTRAINT "AjusteAlquiler_contratoId_fkey" FOREIGN KEY ("contratoId") REFERENCES "Contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ============================================================
-- SQL manual (Prisma no genera exclusion constraints ni CHECKs)
-- ============================================================

-- Extensión para exclusion constraint con igualdad sobre texto
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- No solapar contratos VIGENTES por inmueble (rango [fechaInicio, fechaFin])
ALTER TABLE "Contrato" ADD CONSTRAINT contrato_vigente_sin_solape
  EXCLUDE USING gist (
    "inmuebleId" WITH =,
    daterange("fechaInicio", "fechaFin", '[]') WITH &&
  )
  WHERE (estado = 'VIGENTE');

-- Archivo: exactamente UN dueño (pago, vencimiento o contrato)
ALTER TABLE "Archivo" ADD CONSTRAINT archivo_exactamente_un_duenio
  CHECK (
    ("pagoId" IS NOT NULL)::int +
    ("vencimientoId" IS NOT NULL)::int +
    ("contratoId" IS NOT NULL)::int = 1
  );

-- Sanidad de montos: nunca negativos; montoEsperado nunca 0 (NULL = desconocido)
ALTER TABLE "Vencimiento" ADD CONSTRAINT vencimiento_monto_esperado_positivo
  CHECK ("montoEsperado" IS NULL OR "montoEsperado" > 0);
ALTER TABLE "Vencimiento" ADD CONSTRAINT vencimiento_monto_facturado_positivo
  CHECK ("montoFacturado" IS NULL OR "montoFacturado" > 0);
ALTER TABLE "PagoAplicacion" ADD CONSTRAINT pago_aplicacion_monto_positivo
  CHECK (monto > 0);
ALTER TABLE "Pago" ADD CONSTRAINT pago_monto_total_positivo
  CHECK ("montoTotal" > 0);

-- Períodos coherentes y día de vencimiento válido
ALTER TABLE "Vencimiento" ADD CONSTRAINT vencimiento_periodo_coherente
  CHECK ("periodoDesde" <= "periodoHasta");
ALTER TABLE "Contrato" ADD CONSTRAINT contrato_fechas_coherentes
  CHECK ("fechaInicio" <= "fechaFin");
ALTER TABLE "Contrato" ADD CONSTRAINT contrato_dia_vencimiento_valido
  CHECK ("diaVencimientoAlquiler" BETWEEN 1 AND 31);
ALTER TABLE "ObligacionRecurrente" ADD CONSTRAINT obligacion_dia_vencimiento_valido
  CHECK ("diaVencimiento" IS NULL OR "diaVencimiento" BETWEEN 1 AND 31);
