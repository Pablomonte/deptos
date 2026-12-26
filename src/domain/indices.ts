// Sincronización de índices (ICL diario del BCRA, IPC mensual de INDEC).
// La fuente se inyecta: los fetchers HTTP reales viven en src/lib/fuentes-indices.ts.
import type { PrismaClient, TipoIndice, ValorIndice } from "@/generated/prisma/client";
import { addDays, toDate, toIso } from "./fechas";

export interface PuntoIndice {
  fecha: string; // YYYY-MM-DD
  valor: string;
}

export interface FuenteIndices {
  icl(desde: string, hasta: string): Promise<PuntoIndice[]>;
  ipc(desde: string, hasta: string): Promise<PuntoIndice[]>;
}

/** Desde cuándo poblar si la tabla está vacía (cubre contratos recientes). */
const INICIO_HISTORICO = "2024-01-01";

export async function sincronizarIndices(
  prisma: PrismaClient,
  fuente: FuenteIndices,
  opts: { hoy: string },
): Promise<{ insertados: number }> {
  let insertados = 0;

  const series: [TipoIndice, (desde: string, hasta: string) => Promise<PuntoIndice[]>][] = [
    ["ICL", fuente.icl],
    ["IPC", fuente.ipc],
  ];

  for (const [indice, fetcher] of series) {
    const ultimo = await prisma.valorIndice.findFirst({
      where: { indice },
      orderBy: { fecha: "desc" },
    });
    const desde = ultimo ? addDays(toIso(ultimo.fecha), 1) : INICIO_HISTORICO;
    if (desde > opts.hoy) continue;

    const puntos = await fetcher(desde, opts.hoy);
    if (puntos.length === 0) continue;

    const { count } = await prisma.valorIndice.createMany({
      data: puntos.map((p) => ({ indice, fecha: toDate(p.fecha), valor: p.valor })),
      skipDuplicates: true,
    });
    insertados += count;
  }

  return { insertados };
}

/**
 * Valor del índice a una fecha: el más reciente con fecha <= la pedida
 * (el ICL del día puede no estar publicado; el IPC es mensual).
 */
export async function valorIndiceA(
  prisma: PrismaClient,
  indice: TipoIndice,
  fecha: string,
): Promise<ValorIndice | null> {
  return prisma.valorIndice.findFirst({
    where: { indice, fecha: { lte: toDate(fecha) } },
    orderBy: { fecha: "desc" },
  });
}

/**
 * Los `cantidad` valores más recientes (publicados hasta `hasta`, inclusive),
 * ordenados ascendente por fecha. Para IPC mensual: los últimos N meses
 * publicados al momento del ajuste.
 */
export async function ultimosValores(
  prisma: PrismaClient,
  indice: TipoIndice,
  cantidad: number,
  hasta: string,
): Promise<ValorIndice[]> {
  const desc = await prisma.valorIndice.findMany({
    where: { indice, fecha: { lte: toDate(hasta) } },
    orderBy: { fecha: "desc" },
    take: cantidad,
  });
  return desc.reverse();
}
