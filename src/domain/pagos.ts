// Registro de pagos: un pago puede cubrir varios vencimientos (PagoAplicacion).
// Todo en una transacción; el estadoPago se recalcula desde la Σ de aplicaciones.
import type { MedioPago, Moneda, Parte, Prisma, PrismaClient } from "@/generated/prisma/client";
import { Decimal } from "./decimal";
import { derivarEstadoPago } from "./estado-pago";
import { toDate } from "./fechas";

export interface AplicacionInput {
  vencimientoId: string;
  monto: string;
}

export interface PagoInput {
  fecha: string; // YYYY-MM-DD
  moneda: Moneda;
  montoTotal: string;
  medio: MedioPago;
  pagadoPor: Parte;
  referencia?: string;
  notas?: string;
  aplicaciones: AplicacionInput[];
}

export async function registrarPago(prisma: PrismaClient, input: PagoInput) {
  if (input.aplicaciones.length === 0) {
    throw new Error("El pago debe aplicarse al menos a un vencimiento");
  }

  const suma = input.aplicaciones.reduce((acc, a) => acc.plus(a.monto), new Decimal(0));
  if (suma.gt(input.montoTotal)) {
    throw new Error(
      `La suma de aplicaciones (${suma.toFixed(2)}) excede el monto total del pago (${input.montoTotal})`,
    );
  }

  return prisma.$transaction(async (tx) => {
    const ids = input.aplicaciones.map((a) => a.vencimientoId);
    const vencimientos = await tx.vencimiento.findMany({ where: { id: { in: ids } } });
    if (vencimientos.length !== ids.length) {
      throw new Error("Alguno de los vencimientos no existe");
    }
    for (const v of vencimientos) {
      if (v.estadoPago === "ANULADO") {
        throw new Error(`El vencimiento ${v.periodoLabel} está anulado`);
      }
      if (v.moneda !== input.moneda) {
        throw new Error(
          `La moneda del pago (${input.moneda}) no coincide con la del vencimiento ${v.periodoLabel} (${v.moneda})`,
        );
      }
    }

    const pago = await tx.pago.create({
      data: {
        fecha: toDate(input.fecha),
        moneda: input.moneda,
        montoTotal: input.montoTotal,
        medio: input.medio,
        pagadoPor: input.pagadoPor,
        referencia: input.referencia,
        notas: input.notas,
        aplicaciones: {
          create: input.aplicaciones.map((a) => ({
            vencimientoId: a.vencimientoId,
            moneda: input.moneda,
            monto: a.monto,
          })),
        },
      },
    });

    for (const id of ids) {
      await recalcularEstadoPago(tx, id);
    }
    return pago;
  });
}

/** Recalcula estadoPago desde la Σ de aplicaciones. ANULADO no se toca. */
export async function recalcularEstadoPago(
  tx: Prisma.TransactionClient,
  vencimientoId: string,
): Promise<void> {
  const v = await tx.vencimiento.findUniqueOrThrow({ where: { id: vencimientoId } });
  if (v.estadoPago === "ANULADO") return;

  const agg = await tx.pagoAplicacion.aggregate({
    where: { vencimientoId },
    _sum: { monto: true },
  });

  const estado = derivarEstadoPago({
    montoEsperado: v.montoEsperado?.toString() ?? null,
    montoFacturado: v.montoFacturado?.toString() ?? null,
    sumaAplicaciones: agg._sum.monto?.toString() ?? "0",
  });

  if (estado !== v.estadoPago) {
    await tx.vencimiento.update({ where: { id: vencimientoId }, data: { estadoPago: estado } });
  }
}
