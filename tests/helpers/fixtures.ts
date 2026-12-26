// Fixtures mínimos para tests de integración.
import type { PrismaClient } from "@/generated/prisma/client";

let seq = 0;
const unique = (prefix: string) => `${prefix}-${++seq}-${process.pid}`;

export async function crearContratoBasico(
  prisma: PrismaClient,
  overrides: {
    fechaInicio?: string;
    fechaFin?: string;
    montoAlquilerInicial?: string;
    diaVencimientoAlquiler?: number;
    estado?: "BORRADOR" | "VIGENTE" | "FINALIZADO" | "RESCINDIDO";
    indicePactado?: "ICL" | "IPC" | "MANUAL" | "NINGUNO";
    periodicidadAjusteMeses?: number;
  } = {},
) {
  const inmueble = await prisma.inmueble.create({
    data: { alias: unique("Depto"), direccion: "Calle Falsa 123" },
  });
  const contrato = await prisma.contrato.create({
    data: {
      inmuebleId: inmueble.id,
      fechaFirma: new Date("2026-03-15"),
      fechaInicio: new Date(overrides.fechaInicio ?? "2026-04-01"),
      fechaFin: new Date(overrides.fechaFin ?? "2028-03-31"),
      monedaAlquiler: "ARS",
      montoAlquilerInicial: overrides.montoAlquilerInicial ?? "650000.00",
      diaVencimientoAlquiler: overrides.diaVencimientoAlquiler ?? 10,
      periodicidadAjusteMeses: overrides.periodicidadAjusteMeses ?? 3,
      fechaBaseAjuste: new Date(overrides.fechaInicio ?? "2026-04-01"),
      indicePactado: overrides.indicePactado ?? "ICL",
      estado: overrides.estado ?? "VIGENTE",
    },
  });
  return { inmueble, contrato };
}

export async function crearObligacionAlquiler(prisma: PrismaClient, contratoId: string) {
  return prisma.obligacionRecurrente.create({
    data: {
      contratoId,
      tipo: "ALQUILER",
      pagadorOperativo: "INQUILINO",
      aCargoDe: "INQUILINO",
      montoTipo: "FIJO",
      moneda: "ARS",
      periodicidad: "MENSUAL",
      diaVencimiento: 10,
    },
  });
}

export async function crearObligacionVariable(
  prisma: PrismaClient,
  contratoId: string,
  opts: {
    tipo?: "EDENOR" | "AYSA" | "ABL" | "EXPENSAS";
    periodicidad?: "MENSUAL" | "BIMESTRAL";
    requiereComprobante?: boolean;
    montoEstimado?: string;
  } = {},
) {
  return prisma.obligacionRecurrente.create({
    data: {
      contratoId,
      tipo: opts.tipo ?? "EDENOR",
      pagadorOperativo: "INQUILINO",
      aCargoDe: "INQUILINO",
      requiereComprobante: opts.requiereComprobante ?? true,
      montoTipo: "VARIABLE",
      moneda: "ARS",
      montoEstimado: opts.montoEstimado,
      periodicidad: opts.periodicidad ?? "MENSUAL",
      diaVencimiento: 20,
    },
  });
}
