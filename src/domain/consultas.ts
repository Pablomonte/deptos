// Consultas de dashboard. Devuelven filas planas listas para render.
// "En mora" y "faltante" se derivan por fecha contra `hoy`: nada se persiste.
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { addDays, toDate, toIso } from "./fechas";

export interface FilaVencimiento {
  id: string;
  tipo: string;
  inmuebleAlias: string;
  contratoId: string;
  periodoLabel: string;
  fechaVencimiento: string; // YYYY-MM-DD
  moneda: string;
  montoEsperado: string | null;
  montoFacturado: string | null;
  estadoPago: string;
  pagadorOperativo: string;
  comprobanteEstado: string;
}

export type OrdenFilas = "fecha" | "inmueble" | "tipo";

/** Valor de ?orden= en la URL; cualquier cosa desconocida cae al default. */
export function parsearOrden(valor: string | string[] | undefined): OrdenFilas {
  return valor === "inmueble" || valor === "tipo" ? valor : "fecha";
}

/** Ordena para mostrar: por el criterio elegido y, dentro de cada grupo, por fecha. */
export function ordenarFilas(filas: FilaVencimiento[], orden: OrdenFilas): FilaVencimiento[] {
  const porInmueble = (a: FilaVencimiento, b: FilaVencimiento) =>
    a.inmuebleAlias.localeCompare(b.inmuebleAlias, "es");
  const porTipo = (a: FilaVencimiento, b: FilaVencimiento) => a.tipo.localeCompare(b.tipo, "es");
  const porFecha = (a: FilaVencimiento, b: FilaVencimiento) =>
    a.fechaVencimiento.localeCompare(b.fechaVencimiento);

  const criterios = {
    fecha: [porFecha, porInmueble, porTipo],
    inmueble: [porInmueble, porFecha, porTipo],
    tipo: [porTipo, porFecha, porInmueble],
  }[orden];
  return [...filas].sort((a, b) => {
    for (const comparar of criterios) {
      const r = comparar(a, b);
      if (r !== 0) return r;
    }
    return 0;
  });
}

const contexto = {
  obligacion: true,
  contrato: { include: { inmueble: true } },
} satisfies Prisma.VencimientoInclude;

type VencimientoConContexto = Prisma.VencimientoGetPayload<{ include: typeof contexto }>;

function mapear(v: VencimientoConContexto): FilaVencimiento {
  return {
    id: v.id,
    tipo: v.obligacion.tipo,
    inmuebleAlias: v.contrato.inmueble.alias,
    contratoId: v.contratoId,
    periodoLabel: v.periodoLabel,
    fechaVencimiento: toIso(v.fechaVencimiento),
    moneda: v.moneda,
    montoEsperado: v.montoEsperado?.toFixed(2) ?? null,
    montoFacturado: v.montoFacturado?.toFixed(2) ?? null,
    estadoPago: v.estadoPago,
    pagadorOperativo: v.pagadorOperativo,
    comprobanteEstado: v.comprobanteEstado,
  };
}

const NO_PAGADO = { in: ["SIN_PAGOS", "PARCIAL"] as ("SIN_PAGOS" | "PARCIAL")[] };

/** Vence dentro de [hoy, hoy + dias] y no está pagado ni anulado. */
export async function proximosVencimientos(
  prisma: PrismaClient,
  opts: { hoy: string; dias: number },
): Promise<FilaVencimiento[]> {
  const filas = await prisma.vencimiento.findMany({
    where: {
      estadoPago: NO_PAGADO,
      fechaVencimiento: { gte: toDate(opts.hoy), lte: toDate(addDays(opts.hoy, opts.dias)) },
    },
    include: contexto,
    orderBy: { fechaVencimiento: "asc" },
  });
  return filas.map(mapear);
}

/** Vencidos y no pagados. El día del vencimiento aún no es mora. */
export async function vencimientosEnMora(
  prisma: PrismaClient,
  opts: { hoy: string },
): Promise<FilaVencimiento[]> {
  const filas = await prisma.vencimiento.findMany({
    where: { estadoPago: NO_PAGADO, fechaVencimiento: { lt: toDate(opts.hoy) } },
    include: contexto,
    orderBy: { fechaVencimiento: "asc" },
  });
  return filas.map(mapear);
}

/** Variables sin factura cuyo vencimiento está cerca (o ya pasó). */
export async function facturasFaltantes(
  prisma: PrismaClient,
  opts: { hoy: string; diasAnticipacion: number },
): Promise<FilaVencimiento[]> {
  const filas = await prisma.vencimiento.findMany({
    where: {
      estadoFactura: "FACTURA_PENDIENTE",
      estadoPago: { not: "ANULADO" },
      fechaVencimiento: { lte: toDate(addDays(opts.hoy, opts.diasAnticipacion)) },
    },
    include: contexto,
    orderBy: { fechaVencimiento: "asc" },
  });
  return filas.map(mapear);
}

/** Requieren comprobante, ya vencieron y siguen en PENDIENTE o RECHAZADO. */
export async function comprobantesFaltantes(
  prisma: PrismaClient,
  opts: { hoy: string },
): Promise<FilaVencimiento[]> {
  const filas = await prisma.vencimiento.findMany({
    where: {
      requiereComprobante: true,
      comprobanteEstado: { in: ["PENDIENTE", "RECHAZADO"] },
      estadoPago: { not: "ANULADO" },
      fechaVencimiento: { lt: toDate(opts.hoy) },
    },
    include: contexto,
    orderBy: { fechaVencimiento: "asc" },
  });
  return filas.map(mapear);
}
