// Reportes: resumen por inmueble (separando aCargoDe — habilita liquidar al
// inquilino lo que adelantó el propietario) y deuda acumulada por contrato.
import type { PrismaClient } from "@/generated/prisma/client";
import { Decimal } from "./decimal";
import { toDate } from "./fechas";

export interface LineaResumen {
  vencimientoId: string;
  tipo: string;
  periodoLabel: string;
  moneda: string;
  aCargoDe: "PROPIETARIO" | "INQUILINO";
  pagadorOperativo: "PROPIETARIO" | "INQUILINO";
  /** Objetivo = montoFacturado ?? montoEsperado; null si aún se desconoce (nunca 0). */
  esperado: string | null;
  pagado: string;
  saldo: string | null;
}

export interface ResumenInmueble {
  inmuebleId: string;
  inmuebleAlias: string;
  contratoId: string;
  lineas: LineaResumen[];
  /** Σ pagado de líneas aCargoDe=INQUILINO con pagadorOperativo=PROPIETARIO. */
  aLiquidarAlInquilino: string;
}

/** Resumen por inmueble/contrato en un rango (por fecha de vencimiento). */
export async function resumenPorInmueble(
  prisma: PrismaClient,
  rango: { desde: string; hasta: string },
): Promise<ResumenInmueble[]> {
  const vencimientos = await prisma.vencimiento.findMany({
    where: {
      estadoPago: { not: "ANULADO" },
      fechaVencimiento: { gte: toDate(rango.desde), lte: toDate(rango.hasta) },
    },
    include: {
      obligacion: true,
      aplicaciones: true,
      contrato: { include: { inmueble: true } },
    },
    orderBy: [{ contratoId: "asc" }, { obligacion: { tipo: "asc" } }],
  });

  const porContrato = new Map<string, ResumenInmueble>();

  for (const v of vencimientos) {
    let resumen = porContrato.get(v.contratoId);
    if (!resumen) {
      resumen = {
        inmuebleId: v.contrato.inmueble.id,
        inmuebleAlias: v.contrato.inmueble.alias,
        contratoId: v.contratoId,
        lineas: [],
        aLiquidarAlInquilino: "0.00",
      };
      porContrato.set(v.contratoId, resumen);
    }

    const objetivo = v.montoFacturado ?? v.montoEsperado;
    const pagado = v.aplicaciones.reduce((acc, a) => acc.plus(a.monto.toString()), new Decimal(0));

    resumen.lineas.push({
      vencimientoId: v.id,
      tipo: v.obligacion.tipo,
      periodoLabel: v.periodoLabel,
      moneda: v.moneda,
      aCargoDe: v.aCargoDe,
      pagadorOperativo: v.pagadorOperativo,
      esperado: objetivo?.toFixed(2) ?? null,
      pagado: pagado.toFixed(2),
      saldo: objetivo ? new Decimal(objetivo.toString()).minus(pagado).toFixed(2) : null,
    });
  }

  for (const resumen of porContrato.values()) {
    resumen.aLiquidarAlInquilino = resumen.lineas
      .filter((l) => l.aCargoDe === "INQUILINO" && l.pagadorOperativo === "PROPIETARIO")
      .reduce((acc, l) => acc.plus(l.pagado), new Decimal(0))
      .toFixed(2);
  }

  return [...porContrato.values()];
}

export interface DeudaContrato {
  contratoId: string;
  inmuebleAlias: string;
  /** Σ saldos (objetivo − pagado) de vencidos impagos con objetivo conocido. */
  deuda: string;
  /** Cantidad de vencidos impagos, incluidos los de objetivo desconocido. */
  vencimientosImpagos: number;
}

export async function deudaPorContrato(
  prisma: PrismaClient,
  opts: { hoy: string },
): Promise<DeudaContrato[]> {
  const vencidos = await prisma.vencimiento.findMany({
    where: {
      estadoPago: { in: ["SIN_PAGOS", "PARCIAL"] },
      fechaVencimiento: { lt: toDate(opts.hoy) },
    },
    include: { aplicaciones: true, contrato: { include: { inmueble: true } } },
  });

  const porContrato = new Map<string, DeudaContrato & { acumulado: Decimal }>();

  for (const v of vencidos) {
    let d = porContrato.get(v.contratoId);
    if (!d) {
      d = {
        contratoId: v.contratoId,
        inmuebleAlias: v.contrato.inmueble.alias,
        deuda: "0.00",
        vencimientosImpagos: 0,
        acumulado: new Decimal(0),
      };
      porContrato.set(v.contratoId, d);
    }

    d.vencimientosImpagos += 1;
    const objetivo = v.montoFacturado ?? v.montoEsperado;
    if (objetivo) {
      const pagado = v.aplicaciones.reduce((acc, a) => acc.plus(a.monto.toString()), new Decimal(0));
      const saldo = new Decimal(objetivo.toString()).minus(pagado);
      if (saldo.gt(0)) d.acumulado = d.acumulado.plus(saldo);
    }
  }

  return [...porContrato.values()].map(({ acumulado, ...d }) => ({
    ...d,
    deuda: acumulado.toFixed(2),
  }));
}
