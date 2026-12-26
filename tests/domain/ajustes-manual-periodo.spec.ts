// SPEC (integración): un ajuste MANUAL debe alinearse a la grilla de períodos
// del alquiler (igual que los hitos ICL/IPC, que salen de addMonths(fechaBase)).
// Si el usuario elige una fecha a mitad de período, el ajuste toma el INICIO del
// período que la contiene — así aplicar y materializar coinciden y el mes
// elegido (no el siguiente) queda ajustado.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { aplicarAjuste, crearAjusteManual } from "@/domain/ajustes-flujo";
import { toIso } from "@/domain/fechas";
import { materializarVencimientos } from "@/domain/materializacion";
import { createTestClient, truncateAll } from "../helpers/db";
import { crearContratoBasico, crearObligacionAlquiler } from "../helpers/fixtures";

const prisma = createTestClient();

beforeEach(() => truncateAll(prisma));
afterAll(() => prisma.$disconnect());

describe("ajuste manual alineado al período del alquiler", () => {
  it("una fecha a mitad de mes se alinea al inicio del período que la contiene", async () => {
    const { contrato } = await crearContratoBasico(prisma, {
      fechaInicio: "2026-04-01",
      montoAlquilerInicial: "650000.00",
      indicePactado: "MANUAL",
    });

    const ajuste = await crearAjusteManual(prisma, {
      contratoId: contrato.id,
      fechaEfectiva: "2026-08-15",
      montoNuevo: "800000.00",
    });

    expect(toIso(ajuste.periodoDesde)).toBe("2026-08-01");
    expect(toIso(ajuste.fechaEfectiva)).toBe("2026-08-01");
  });

  it("aplicar ajusta el mes que contiene la fecha y los siguientes impagos", async () => {
    const { contrato } = await crearContratoBasico(prisma, {
      fechaInicio: "2026-04-01",
      montoAlquilerInicial: "650000.00",
      indicePactado: "MANUAL",
    });
    await crearObligacionAlquiler(prisma, contrato.id);
    await materializarVencimientos(prisma, { hoy: "2026-06-03" }); // junio..septiembre

    const ajuste = await crearAjusteManual(prisma, {
      contratoId: contrato.id,
      fechaEfectiva: "2026-08-15",
      montoNuevo: "800000.00",
    });
    await aplicarAjuste(prisma, { ajusteId: ajuste.id });

    const alquileres = await prisma.vencimiento.findMany({
      where: { obligacion: { tipo: "ALQUILER" } },
      orderBy: { periodoDesde: "asc" },
    });
    expect(alquileres.map((v) => v.montoEsperado?.toString())).toEqual([
      "650000", // junio
      "650000", // julio
      "800000", // agosto: contiene la fecha → ajustado
      "800000", // septiembre
    ]);
  });

  it("respeta la grilla cuando el contrato no arranca el día 1", async () => {
    const { contrato } = await crearContratoBasico(prisma, {
      fechaInicio: "2026-04-10",
      montoAlquilerInicial: "650000.00",
      indicePactado: "MANUAL",
    });

    const ajuste = await crearAjusteManual(prisma, {
      contratoId: contrato.id,
      fechaEfectiva: "2026-08-20",
      montoNuevo: "800000.00",
    });

    expect(toIso(ajuste.periodoDesde)).toBe("2026-08-10");
    expect(toIso(ajuste.fechaEfectiva)).toBe("2026-08-10");
  });

  it("una fecha que ya es inicio de período queda igual", async () => {
    const { contrato } = await crearContratoBasico(prisma, {
      fechaInicio: "2026-04-01",
      montoAlquilerInicial: "650000.00",
      indicePactado: "MANUAL",
    });

    const ajuste = await crearAjusteManual(prisma, {
      contratoId: contrato.id,
      fechaEfectiva: "2026-09-01",
      montoNuevo: "800000.00",
    });

    expect(toIso(ajuste.periodoDesde)).toBe("2026-09-01");
  });
});
