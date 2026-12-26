// SPEC (integración): al CORREGIR el monto inicial del contrato, las propuestas
// de ajuste se recalculan desde el nuevo inicial (opción 1, "recalcular").
// Reglas acordadas:
// - montoAnterior de toda propuesta (pendiente o aplicada) se recomputa con el
//   nuevo inicial (encadenando los ajustes aplicados previos).
// - ICL/IPC: montoNuevo = montoAnterior × coeficiente (mismo coeficiente).
// - MANUAL: la base se actualiza pero el montoNuevo fijado a mano se respeta.
// - Las APLICADAS siguen aplicadas y, como su montoNuevo cambió, se reescribe el
//   montoEsperado de sus alquileres futuros impagos (pagados/anulados intactos).
// - Si el monto inicial no cambia, no se toca ninguna propuesta.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { aplicarAjuste } from "@/domain/ajustes-flujo";
import { actualizarContrato } from "@/domain/entidades";
import { materializarVencimientos } from "@/domain/materializacion";
import { createTestClient, truncateAll } from "../helpers/db";
import { crearContratoBasico, crearObligacionAlquiler } from "../helpers/fixtures";

const prisma = createTestClient();

beforeEach(() => truncateAll(prisma));
afterAll(() => prisma.$disconnect());

describe("recalcular ajustes al cambiar el monto inicial", () => {
  it("recalcula una propuesta ICL pendiente desde el nuevo inicial", async () => {
    const { contrato } = await crearContratoBasico(prisma, { montoAlquilerInicial: "650000.00" });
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

    await actualizarContrato(prisma, {
      contratoId: contrato.id,
      datos: { montoAlquilerInicial: "700000.00" },
    });

    const recalc = await prisma.ajusteAlquiler.findUniqueOrThrow({ where: { id: ajuste.id } });
    expect(recalc.montoAnterior.toString()).toBe("700000");
    expect(recalc.montoNuevo.toString()).toBe("770000"); // 700000 × 1.10
  });

  it("en una propuesta MANUAL actualiza la base pero respeta el monto fijado", async () => {
    const { contrato } = await crearContratoBasico(prisma, {
      montoAlquilerInicial: "650000.00",
      indicePactado: "MANUAL",
    });
    const ajuste = await prisma.ajusteAlquiler.create({
      data: {
        contratoId: contrato.id,
        fechaEfectiva: new Date("2026-07-01"),
        periodoDesde: new Date("2026-07-01"),
        moneda: "ARS",
        indiceUsado: "MANUAL",
        montoAnterior: "650000.00",
        montoNuevo: "800000.00",
        aplicado: false,
      },
    });

    await actualizarContrato(prisma, {
      contratoId: contrato.id,
      datos: { montoAlquilerInicial: "700000.00" },
    });

    const recalc = await prisma.ajusteAlquiler.findUniqueOrThrow({ where: { id: ajuste.id } });
    expect(recalc.montoAnterior.toString()).toBe("700000");
    expect(recalc.montoNuevo.toString()).toBe("800000"); // fijado a mano: intacto
  });

  it("recalcula un ajuste aplicado y reescribe los alquileres futuros impagos", async () => {
    const { contrato } = await crearContratoBasico(prisma, { montoAlquilerInicial: "650000.00" });
    await crearObligacionAlquiler(prisma, contrato.id);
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
    await aplicarAjuste(prisma, { ajusteId: ajuste.id }); // julio.. = 715000

    await actualizarContrato(prisma, {
      contratoId: contrato.id,
      datos: { montoAlquilerInicial: "700000.00" },
    });

    const recalc = await prisma.ajusteAlquiler.findUniqueOrThrow({ where: { id: ajuste.id } });
    expect(recalc.aplicado).toBe(true);
    expect(recalc.montoAnterior.toString()).toBe("700000");
    expect(recalc.montoNuevo.toString()).toBe("770000");

    const alquileres = await prisma.vencimiento.findMany({
      where: { obligacion: { tipo: "ALQUILER" } },
      orderBy: { periodoDesde: "asc" },
    });
    expect(alquileres.map((v) => v.montoEsperado?.toString())).toEqual([
      "650000", // junio: anterior al ajuste, intacto
      "770000", // julio en adelante: recalculado desde el nuevo inicial
      "770000",
      "770000",
    ]);
  });

  it("no toca las propuestas si el monto inicial no cambia", async () => {
    const { contrato } = await crearContratoBasico(prisma, { montoAlquilerInicial: "650000.00" });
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

    await actualizarContrato(prisma, {
      contratoId: contrato.id,
      datos: { diaVencimientoAlquiler: 15 },
    });

    const igual = await prisma.ajusteAlquiler.findUniqueOrThrow({ where: { id: ajuste.id } });
    expect(igual.montoAnterior.toString()).toBe("650000");
    expect(igual.montoNuevo.toString()).toBe("715000");
  });
});
