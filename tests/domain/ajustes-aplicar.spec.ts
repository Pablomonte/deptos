// SPEC (integración): aplicación de un ajuste (confirmación humana).
// Reglas (plan auditado):
// - aplicar marca aplicado=true y actualiza montoEsperado SOLO de vencimientos
//   de ALQUILER con periodoDesde >= periodoDesde del ajuste y aún impagos.
// - Los pagados/anulados y los de otros tipos (servicios) quedan intactos.
// - estadoPago se recalcula (un PARCIAL puede cambiar contra el nuevo monto).
// - Re-aplicar un ajuste ya aplicado falla.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { aplicarAjuste } from "@/domain/ajustes-flujo";
import { materializarVencimientos } from "@/domain/materializacion";
import { registrarPago } from "@/domain/pagos";
import { createTestClient, truncateAll } from "../helpers/db";
import {
  crearContratoBasico,
  crearObligacionAlquiler,
  crearObligacionVariable,
} from "../helpers/fixtures";

const prisma = createTestClient();

beforeEach(() => truncateAll(prisma));
afterAll(() => prisma.$disconnect());

async function setup() {
  const { contrato } = await crearContratoBasico(prisma);
  await crearObligacionAlquiler(prisma, contrato.id);
  await crearObligacionVariable(prisma, contrato.id); // EDENOR, para verificar que no se toca
  await materializarVencimientos(prisma, { hoy: "2026-06-03" }); // junio..septiembre

  const ajuste = await prisma.ajusteAlquiler.create({
    data: {
      contratoId: contrato.id,
      fechaEfectiva: new Date("2026-07-01"),
      periodoDesde: new Date("2026-07-01"),
      moneda: "ARS",
      indiceUsado: "ICL",
      coeficiente: "1.10000000",
      montoAnterior: "650000.00",
      montoNuevo: "715000.00",
      aplicado: false,
    },
  });
  return { contrato, ajuste };
}

describe("aplicarAjuste", () => {
  it("marca aplicado y actualiza solo alquileres futuros impagos", async () => {
    const { ajuste } = await setup();

    await aplicarAjuste(prisma, { ajusteId: ajuste.id });

    expect((await prisma.ajusteAlquiler.findUniqueOrThrow({ where: { id: ajuste.id } })).aplicado).toBe(true);

    const alquileres = await prisma.vencimiento.findMany({
      where: { obligacion: { tipo: "ALQUILER" } },
      orderBy: { periodoDesde: "asc" },
    });
    expect(alquileres.map((v) => v.montoEsperado?.toString())).toEqual([
      "650000", // junio: anterior al ajuste, intacto
      "715000", // julio en adelante: ajustado
      "715000",
      "715000",
    ]);

    // los servicios no se tocan
    const edenor = await prisma.vencimiento.findMany({
      where: { obligacion: { tipo: "EDENOR" } },
    });
    expect(edenor.every((v) => v.montoEsperado === null)).toBe(true);
  });

  it("un alquiler futuro ya pagado no se modifica", async () => {
    const { ajuste } = await setup();
    const julio = await prisma.vencimiento.findFirstOrThrow({
      where: { periodoLabel: "2026-07", obligacion: { tipo: "ALQUILER" } },
    });
    await registrarPago(prisma, {
      fecha: "2026-06-04",
      moneda: "ARS",
      montoTotal: "650000.00",
      medio: "TRANSFERENCIA",
      pagadoPor: "INQUILINO",
      aplicaciones: [{ vencimientoId: julio.id, monto: "650000.00" }],
    });

    await aplicarAjuste(prisma, { ajusteId: ajuste.id });

    const julioFinal = await prisma.vencimiento.findUniqueOrThrow({ where: { id: julio.id } });
    expect(julioFinal.montoEsperado?.toString()).toBe("650000"); // pagado: intacto
    expect(julioFinal.estadoPago).toBe("PAGADO");

    const agosto = await prisma.vencimiento.findFirstOrThrow({
      where: { periodoLabel: "2026-08", obligacion: { tipo: "ALQUILER" } },
    });
    expect(agosto.montoEsperado?.toString()).toBe("715000");
  });

  it("recalcula estadoPago de un PARCIAL contra el nuevo monto", async () => {
    const { ajuste } = await setup();
    const julio = await prisma.vencimiento.findFirstOrThrow({
      where: { periodoLabel: "2026-07", obligacion: { tipo: "ALQUILER" } },
    });
    // pago parcial de 300000 sobre 650000
    await registrarPago(prisma, {
      fecha: "2026-06-04",
      moneda: "ARS",
      montoTotal: "300000.00",
      medio: "TRANSFERENCIA",
      pagadoPor: "INQUILINO",
      aplicaciones: [{ vencimientoId: julio.id, monto: "300000.00" }],
    });

    await aplicarAjuste(prisma, { ajusteId: ajuste.id });

    const julioFinal = await prisma.vencimiento.findUniqueOrThrow({ where: { id: julio.id } });
    expect(julioFinal.montoEsperado?.toString()).toBe("715000"); // impago: se ajusta
    expect(julioFinal.estadoPago).toBe("PARCIAL"); // 300000 < 715000
  });

  it("re-aplicar falla", async () => {
    const { ajuste } = await setup();
    await aplicarAjuste(prisma, { ajusteId: ajuste.id });
    await expect(aplicarAjuste(prisma, { ajusteId: ajuste.id })).rejects.toThrow(/aplicado/i);
  });
});
