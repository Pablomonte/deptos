// Acciones de recuperación: equivocarse sin tocar SQL.
import type { PrismaClient } from "@/generated/prisma/client";
import { recalcularEstadoPago } from "./pagos";

/**
 * Elimina un pago (con sus aplicaciones y archivos adjuntos en DB) y
 * recalcula el estado de los vencimientos que cubría.
 * El archivo físico queda en storage (sin referencia); aceptable a esta escala.
 */
export async function eliminarPago(prisma: PrismaClient, opts: { pagoId: string }): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const aplicaciones = await tx.pagoAplicacion.findMany({ where: { pagoId: opts.pagoId } });
    if (aplicaciones.length === 0) {
      // valida que el pago exista aunque no tenga aplicaciones
      await tx.pago.findUniqueOrThrow({ where: { id: opts.pagoId } });
    }
    await tx.archivo.deleteMany({ where: { pagoId: opts.pagoId } });
    await tx.pago.delete({ where: { id: opts.pagoId } }); // cascade → aplicaciones
    for (const a of aplicaciones) {
      await recalcularEstadoPago(tx, a.vencimientoId);
    }
  });
}

/** Anula un vencimiento (sale de mora/deuda/reportes). Exige motivo y sin pagos. */
export async function anularVencimiento(
  prisma: PrismaClient,
  opts: { vencimientoId: string; motivo: string },
): Promise<void> {
  if (!opts.motivo.trim()) throw new Error("La anulación requiere un motivo");

  const pagos = await prisma.pagoAplicacion.count({ where: { vencimientoId: opts.vencimientoId } });
  if (pagos > 0) {
    throw new Error("El vencimiento tiene pagos aplicados; eliminá el pago primero");
  }

  await prisma.vencimiento.update({
    where: { id: opts.vencimientoId },
    data: { estadoPago: "ANULADO", anulacionMotivo: opts.motivo },
  });
}

/** La obligación deja de materializar períodos nuevos; los existentes quedan. */
export async function desactivarObligacion(
  prisma: PrismaClient,
  opts: { obligacionId: string },
): Promise<void> {
  await prisma.obligacionRecurrente.update({
    where: { id: opts.obligacionId },
    data: { activa: false },
  });
}
