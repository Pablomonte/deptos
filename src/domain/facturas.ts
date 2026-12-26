// Registro de la factura real de un servicio variable: fija el monto a cubrir
// y puede corregir la fecha de vencimiento estimada. Recalcula el estado de pago.
import type { PrismaClient } from "@/generated/prisma/client";
import { Decimal } from "./decimal";
import { toDate } from "./fechas";
import { recalcularEstadoPago } from "./pagos";

export interface FacturaInput {
  vencimientoId: string;
  montoFacturado: string;
  fechaVencimiento?: string; // YYYY-MM-DD — si la factura real trae otra fecha
}

export async function registrarFactura(prisma: PrismaClient, input: FacturaInput) {
  if (new Decimal(input.montoFacturado).lte(0)) {
    throw new Error(`El monto facturado debe ser positivo: ${input.montoFacturado}`);
  }

  return prisma.$transaction(async (tx) => {
    await tx.vencimiento.update({
      where: { id: input.vencimientoId },
      data: {
        montoFacturado: input.montoFacturado,
        facturaRecibida: true,
        estadoFactura: "FACTURADO",
        ...(input.fechaVencimiento ? { fechaVencimiento: toDate(input.fechaVencimiento) } : {}),
      },
    });
    await recalcularEstadoPago(tx, input.vencimientoId);
  });
}
