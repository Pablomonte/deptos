// SPEC (integración): reparación de datos para ajustes "legados" creados antes
// de alinear los manuales a la grilla de períodos (periodoDesde sin alinear).
// - realinearAjustes: alinea periodoDesde/fechaEfectiva al inicio del período que
//   los contiene y re-sincroniza los alquileres impagos afectados.
// - aplicarAjuste: alinea por las dudas antes de aplicar (defensa para propuestas
//   viejas sin alinear).
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { aplicarAjuste, realinearAjustes } from "@/domain/ajustes-flujo";
import { toIso } from "@/domain/fechas";
import { materializarVencimientos } from "@/domain/materializacion";
import { createTestClient, truncateAll } from "../helpers/db";
import { crearContratoBasico, crearObligacionAlquiler } from "../helpers/fixtures";

const prisma = createTestClient();

beforeEach(() => truncateAll(prisma));
afterAll(() => prisma.$disconnect());

async function montosAlquiler(contratoId: string) {
  const vs = await prisma.vencimiento.findMany({
    where: { contratoId, obligacion: { tipo: "ALQUILER" } },
    orderBy: { periodoDesde: "asc" },
  });
  return vs.map((v) => v.montoEsperado?.toString());
}

describe("realinearAjustes (reparación de datos)", () => {
  it("re-alinea un ajuste aplicado sin alinear y reescribe el mes que lo contiene", async () => {
    const { contrato } = await crearContratoBasico(prisma, {
      fechaInicio: "2026-04-01",
      montoAlquilerInicial: "650000.00",
      indicePactado: "MANUAL",
    });
    await crearObligacionAlquiler(prisma, contrato.id);
    await materializarVencimientos(prisma, { hoy: "2026-06-03" }); // junio..septiembre, todos 650000

    // Fila "legada": aplicada con periodoDesde a mitad de mes (07-15) → julio quedó afuera.
    const ajuste = await prisma.ajusteAlquiler.create({
      data: {
        contratoId: contrato.id,
        fechaEfectiva: new Date("2026-07-15"),
        periodoDesde: new Date("2026-07-15"),
        moneda: "ARS",
        indiceUsado: "MANUAL",
        montoAnterior: "650000.00",
        montoNuevo: "800000.00",
        aplicado: true,
      },
    });

    await realinearAjustes(prisma, { contratoId: contrato.id });

    const recalc = await prisma.ajusteAlquiler.findUniqueOrThrow({ where: { id: ajuste.id } });
    expect(toIso(recalc.periodoDesde)).toBe("2026-07-01");
    expect(toIso(recalc.fechaEfectiva)).toBe("2026-07-01");
    expect(await montosAlquiler(contrato.id)).toEqual([
      "650000", // junio
      "800000", // julio: ahora incluido
      "800000",
      "800000",
    ]);
  });

  it("es idempotente: un ajuste ya alineado no cambia montos", async () => {
    const { contrato } = await crearContratoBasico(prisma, {
      fechaInicio: "2026-04-01",
      montoAlquilerInicial: "650000.00",
    });
    await crearObligacionAlquiler(prisma, contrato.id);
    await materializarVencimientos(prisma, { hoy: "2026-06-03" });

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

    await realinearAjustes(prisma, { contratoId: contrato.id });

    expect(await montosAlquiler(contrato.id)).toEqual(["650000", "715000", "715000", "715000"]);
  });
});

describe("aplicarAjuste alinea propuestas legadas", () => {
  it("alinea periodoDesde antes de aplicar y ajusta el mes que contiene la fecha", async () => {
    const { contrato } = await crearContratoBasico(prisma, {
      fechaInicio: "2026-04-01",
      montoAlquilerInicial: "650000.00",
      indicePactado: "MANUAL",
    });
    await crearObligacionAlquiler(prisma, contrato.id);
    await materializarVencimientos(prisma, { hoy: "2026-06-03" });

    // Propuesta legada sin alinear (07-15).
    const ajuste = await prisma.ajusteAlquiler.create({
      data: {
        contratoId: contrato.id,
        fechaEfectiva: new Date("2026-07-15"),
        periodoDesde: new Date("2026-07-15"),
        moneda: "ARS",
        indiceUsado: "MANUAL",
        montoAnterior: "650000.00",
        montoNuevo: "800000.00",
        aplicado: false,
      },
    });

    await aplicarAjuste(prisma, { ajusteId: ajuste.id });

    const recalc = await prisma.ajusteAlquiler.findUniqueOrThrow({ where: { id: ajuste.id } });
    expect(toIso(recalc.periodoDesde)).toBe("2026-07-01");
    expect(await montosAlquiler(contrato.id)).toEqual(["650000", "800000", "800000", "800000"]);
  });
});
