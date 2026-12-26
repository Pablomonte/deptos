// Job de materialización: convierte plantillas (ObligacionRecurrente) en
// Vencimientos concretos dentro de un horizonte. Idempotente por
// UNIQUE(obligacionId, periodoDesde) + skipDuplicates.
import type { PrismaClient, Prisma } from "@/generated/prisma/client";
import { montoVigente } from "./ajustes";
import { toDate, toIso } from "./fechas";
import {
  HORIZONTE_MESES_DEFAULT,
  addMonths,
  fechaVencimientoDelPeriodo,
  generarPeriodos,
  type Periodicidad,
} from "./periodos";

export interface ResultadoMaterializacion {
  creados: number;
}

type ObligacionConContrato = Prisma.ObligacionRecurrenteGetPayload<{
  include: { contrato: { include: { ajustes: true } } };
}>;

/** Arma la fila de un Vencimiento para un período (snapshots + monto + estados). */
function construirFilaVencimiento(
  obligacion: ObligacionConContrato,
  periodo: { desde: string; hasta: string; label: string },
): Prisma.VencimientoCreateManyInput {
  const { contrato } = obligacion;
  const dia = obligacion.diaVencimiento ?? contrato.diaVencimientoAlquiler;
  const esAlquiler = obligacion.tipo === "ALQUILER";
  const esVariable = obligacion.montoTipo === "VARIABLE";

  // VARIABLE → NULL (el estimado es solo informativo); ALQUILER → monto vigente.
  const montoEsperado = esVariable
    ? null
    : esAlquiler
      ? montoVigente({
          montoInicial: contrato.montoAlquilerInicial.toString(),
          ajustes: contrato.ajustes.map((a) => ({
            fechaEfectiva: toIso(a.fechaEfectiva),
            montoNuevo: a.montoNuevo.toString(),
            aplicado: a.aplicado,
          })),
          fecha: periodo.desde,
        })
      : (obligacion.montoEstimado?.toString() ?? null);

  return {
    obligacionId: obligacion.id,
    contratoId: contrato.id,
    periodoDesde: toDate(periodo.desde),
    periodoHasta: toDate(periodo.hasta),
    periodoLabel: periodo.label,
    fechaVencimiento: toDate(fechaVencimientoDelPeriodo(periodo.desde, dia)),
    moneda: esAlquiler ? contrato.monedaAlquiler : obligacion.moneda,
    montoEsperado,
    pagadorOperativo: obligacion.pagadorOperativo,
    aCargoDe: obligacion.aCargoDe,
    requiereComprobante: obligacion.requiereComprobante,
    estadoFactura: esVariable ? "FACTURA_PENDIENTE" : "NO_APLICA",
    comprobanteEstado: obligacion.requiereComprobante ? "PENDIENTE" : "NO_REQUIERE",
  };
}

export async function materializarVencimientos(
  prisma: PrismaClient,
  opts: { hoy: string; horizontes?: Partial<Record<Periodicidad, number>> },
): Promise<ResultadoMaterializacion> {
  const run = await prisma.jobRun.create({ data: { job: "materializar_vencimientos" } });
  try {
    const resultado = await materializar(prisma, opts);
    await prisma.jobRun.update({
      where: { id: run.id },
      data: { estado: "OK", fin: new Date(), metricas: { creados: resultado.creados } },
    });
    return resultado;
  } catch (error) {
    await prisma.jobRun.update({
      where: { id: run.id },
      data: { estado: "ERROR", fin: new Date(), error: String(error) },
    });
    throw error;
  }
}

/**
 * Crea (idempotente) el Vencimiento de un período puntual de una obligación.
 * Usado para cargar facturas de períodos pasados desde la cola de ingesta:
 * la materialización normal solo va hacia adelante, así que un período vencido
 * no tiene vencimiento al cual engancharse hasta crearlo acá.
 */
export async function crearVencimientoDePeriodo(
  prisma: PrismaClient,
  opts: { obligacionId: string; periodoDesde: string },
): Promise<{ id: string; creado: boolean }> {
  const obligacion = await prisma.obligacionRecurrente.findUniqueOrThrow({
    where: { id: opts.obligacionId },
    include: { contrato: { include: { ajustes: true } } },
  });
  const periodicidad = obligacion.periodicidad as Periodicidad;
  const ancla = toIso(obligacion.vigenteDesde ?? obligacion.contrato.fechaInicio);
  // El período alineado al ancla que contiene periodoDesde.
  const [periodo] = generarPeriodos({
    periodicidad,
    ancla,
    desde: opts.periodoDesde,
    hasta: opts.periodoDesde,
  });
  if (!periodo) {
    throw new Error(`Período fuera del rango de la obligación: ${opts.periodoDesde}`);
  }

  const fila = construirFilaVencimiento(obligacion, periodo);
  const existente = await prisma.vencimiento.findUnique({
    where: {
      obligacionId_periodoDesde: { obligacionId: obligacion.id, periodoDesde: fila.periodoDesde },
    },
  });
  if (existente) return { id: existente.id, creado: false };
  const creado = await prisma.vencimiento.create({ data: fila });
  return { id: creado.id, creado: true };
}

async function materializar(
  prisma: PrismaClient,
  opts: { hoy: string; horizontes?: Partial<Record<Periodicidad, number>> },
): Promise<ResultadoMaterializacion> {
  const obligaciones = await prisma.obligacionRecurrente.findMany({
    where: { activa: true, contrato: { estado: "VIGENTE" } },
    include: { contrato: { include: { ajustes: true } } },
  });

  const filas: Prisma.VencimientoCreateManyInput[] = [];

  for (const obligacion of obligaciones) {
    const { contrato } = obligacion;
    const periodicidad = obligacion.periodicidad as Periodicidad;
    const horizonteMeses =
      opts.horizontes?.[periodicidad] ?? HORIZONTE_MESES_DEFAULT[periodicidad];

    // Fin efectivo: lo más restrictivo entre horizonte, fin de contrato y vigencia.
    const limites = [
      addMonths(opts.hoy, horizonteMeses),
      toIso(contrato.fechaFin),
      obligacion.vigenteHasta ? toIso(obligacion.vigenteHasta) : null,
    ].filter((x): x is string => x !== null);
    const hasta = limites.sort()[0];

    const ancla = toIso(obligacion.vigenteDesde ?? contrato.fechaInicio);
    const periodos = generarPeriodos({ periodicidad, ancla, desde: opts.hoy, hasta });

    for (const periodo of periodos) {
      filas.push(construirFilaVencimiento(obligacion, periodo));
    }
  }

  const { count } = await prisma.vencimiento.createMany({
    data: filas,
    skipDuplicates: true, // idempotencia: UNIQUE(obligacionId, periodoDesde)
  });
  return { creados: count };
}
