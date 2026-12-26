// Flujo de comprobantes: se adjuntan al PAGO; los vencimientos cubiertos que
// requieren comprobante pasan a PRESENTADO; el propietario verifica o rechaza.
import type { PrismaClient } from "@/generated/prisma/client";

export interface ArchivoMeta {
  nombreOriginal: string;
  mime: string;
  tamanoBytes: number;
  checksum: string;
  storagePath: string;
}

export async function adjuntarComprobanteAPago(
  prisma: PrismaClient,
  input: { pagoId: string; archivo: ArchivoMeta; subidoPorId?: string },
) {
  return prisma.$transaction(async (tx) => {
    const pago = await tx.pago.findUniqueOrThrow({
      where: { id: input.pagoId },
      include: { aplicaciones: true },
    });

    const archivo = await tx.archivo.create({
      data: {
        tipo: "COMPROBANTE_PAGO",
        pagoId: pago.id,
        subidoPorId: input.subidoPorId,
        ...input.archivo,
      },
    });

    // Solo presenta lo que sigue exigible; VERIFICADO no se pisa.
    await tx.vencimiento.updateMany({
      where: {
        id: { in: pago.aplicaciones.map((a) => a.vencimientoId) },
        requiereComprobante: true,
        comprobanteEstado: { in: ["PENDIENTE", "RECHAZADO"] },
      },
      data: { comprobanteEstado: "PRESENTADO" },
    });

    return archivo;
  });
}

export async function revisarComprobante(
  prisma: PrismaClient,
  input: { vencimientoId: string; resultado: "VERIFICADO" | "RECHAZADO" },
): Promise<void> {
  const v = await prisma.vencimiento.findUniqueOrThrow({ where: { id: input.vencimientoId } });
  if (v.comprobanteEstado !== "PRESENTADO") {
    throw new Error("El comprobante no fue presentado aún; no hay nada que revisar");
  }
  await prisma.vencimiento.update({
    where: { id: input.vencimientoId },
    data: { comprobanteEstado: input.resultado },
  });
}
