// SPEC (integración): flujo de comprobantes.
// Reglas (plan auditado):
// - El comprobante se adjunta al PAGO (Archivo con pagoId).
// - Los vencimientos cubiertos por ese pago que requieren comprobante
//   pasan PENDIENTE/RECHAZADO → PRESENTADO.
// - El propietario revisa: PRESENTADO → VERIFICADO o RECHAZADO.
// - RECHAZADO vuelve a contar como faltante (lo cubre consultas.spec).
// - Los que NO requieren comprobante no se tocan (NO_REQUIERE).
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { adjuntarComprobanteAPago, revisarComprobante } from "@/domain/comprobantes";
import { materializarVencimientos } from "@/domain/materializacion";
import { registrarPago } from "@/domain/pagos";
import { createTestClient, truncateAll } from "../helpers/db";
import {
  crearContratoBasico,
  crearObligacionAlquiler,
  crearObligacionVariable,
} from "../helpers/fixtures";

const prisma = createTestClient();
const HOY = "2026-06-03";

beforeEach(() => truncateAll(prisma));
afterAll(() => prisma.$disconnect());

const archivoFake = (n: number) => ({
  nombreOriginal: `comprobante-${n}.pdf`,
  mime: "application/pdf",
  tamanoBytes: 1234,
  checksum: `checksum-${n}`,
  storagePath: `2026/06/test-${n}.pdf`,
});

async function setup() {
  const { contrato } = await crearContratoBasico(prisma);
  await crearObligacionAlquiler(prisma, contrato.id); // NO requiere comprobante
  await crearObligacionVariable(prisma, contrato.id, { requiereComprobante: true }); // EDENOR
  await materializarVencimientos(prisma, { hoy: HOY });

  const alquiler = await prisma.vencimiento.findFirstOrThrow({
    where: { periodoLabel: "2026-06", obligacion: { tipo: "ALQUILER" } },
  });
  const edenor = await prisma.vencimiento.findFirstOrThrow({
    where: { periodoLabel: "2026-06", obligacion: { tipo: "EDENOR" } },
  });

  const pago = await registrarPago(prisma, {
    fecha: HOY,
    moneda: "ARS",
    montoTotal: "700000.00",
    medio: "TRANSFERENCIA",
    pagadoPor: "INQUILINO",
    aplicaciones: [
      { vencimientoId: alquiler.id, monto: "650000.00" },
      { vencimientoId: edenor.id, monto: "50000.00" },
    ],
  });
  return { alquiler, edenor, pago };
}

describe("adjuntarComprobanteAPago", () => {
  it("crea el Archivo vinculado al pago y presenta los vencimientos que requieren", async () => {
    const { alquiler, edenor, pago } = await setup();

    await adjuntarComprobanteAPago(prisma, { pagoId: pago.id, archivo: archivoFake(1) });

    const archivo = await prisma.archivo.findFirstOrThrow({ where: { pagoId: pago.id } });
    expect(archivo.tipo).toBe("COMPROBANTE_PAGO");
    expect(archivo.vencimientoId).toBeNull(); // exactamente un dueño: el pago

    const e = await prisma.vencimiento.findUniqueOrThrow({ where: { id: edenor.id } });
    expect(e.comprobanteEstado).toBe("PRESENTADO");

    // el alquiler no requiere comprobante: queda NO_REQUIERE
    const a = await prisma.vencimiento.findUniqueOrThrow({ where: { id: alquiler.id } });
    expect(a.comprobanteEstado).toBe("NO_REQUIERE");
  });

  it("re-presentar tras un rechazo: RECHAZADO → PRESENTADO", async () => {
    const { edenor, pago } = await setup();
    await adjuntarComprobanteAPago(prisma, { pagoId: pago.id, archivo: archivoFake(1) });
    await revisarComprobante(prisma, { vencimientoId: edenor.id, resultado: "RECHAZADO" });

    await adjuntarComprobanteAPago(prisma, { pagoId: pago.id, archivo: archivoFake(2) });
    const e = await prisma.vencimiento.findUniqueOrThrow({ where: { id: edenor.id } });
    expect(e.comprobanteEstado).toBe("PRESENTADO");
  });

  it("no pisa un comprobante ya VERIFICADO", async () => {
    const { edenor, pago } = await setup();
    await adjuntarComprobanteAPago(prisma, { pagoId: pago.id, archivo: archivoFake(1) });
    await revisarComprobante(prisma, { vencimientoId: edenor.id, resultado: "VERIFICADO" });

    await adjuntarComprobanteAPago(prisma, { pagoId: pago.id, archivo: archivoFake(2) });
    const e = await prisma.vencimiento.findUniqueOrThrow({ where: { id: edenor.id } });
    expect(e.comprobanteEstado).toBe("VERIFICADO");
  });

  it("rechaza pago inexistente", async () => {
    await expect(
      adjuntarComprobanteAPago(prisma, { pagoId: "nope", archivo: archivoFake(1) }),
    ).rejects.toThrow();
  });
});

describe("revisarComprobante", () => {
  it("PRESENTADO → VERIFICADO / RECHAZADO", async () => {
    const { edenor, pago } = await setup();
    await adjuntarComprobanteAPago(prisma, { pagoId: pago.id, archivo: archivoFake(1) });

    await revisarComprobante(prisma, { vencimientoId: edenor.id, resultado: "VERIFICADO" });
    const e = await prisma.vencimiento.findUniqueOrThrow({ where: { id: edenor.id } });
    expect(e.comprobanteEstado).toBe("VERIFICADO");
  });

  it("no permite revisar lo que no fue presentado", async () => {
    const { edenor } = await setup();
    await expect(
      revisarComprobante(prisma, { vencimientoId: edenor.id, resultado: "VERIFICADO" }),
    ).rejects.toThrow(/presentado/i);
  });
});
