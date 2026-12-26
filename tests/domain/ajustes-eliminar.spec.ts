// SPEC (integración): eliminar un ajuste (para corregir uno cargado por error).
// - Si estaba APLICADO, los alquileres impagos vuelven al monto vigente sin él
//   (encadenando los ajustes restantes); los pagados/anulados quedan intactos.
// - Si era una propuesta pendiente, no toca vencimientos.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { aplicarAjuste, eliminarAjuste } from "@/domain/ajustes-flujo";
import { materializarVencimientos } from "@/domain/materializacion";
import { registrarPago } from "@/domain/pagos";
import { createTestClient, truncateAll } from "../helpers/db";
import { crearContratoBasico, crearObligacionAlquiler } from "../helpers/fixtures";

const prisma = createTestClient();

beforeEach(() => truncateAll(prisma));
afterAll(() => prisma.$disconnect());

async function montos(contratoId: string) {
  const vs = await prisma.vencimiento.findMany({
    where: { contratoId, obligacion: { tipo: "ALQUILER" } },
    orderBy: { periodoDesde: "asc" },
  });
  return vs.map((v) => v.montoEsperado?.toString());
}

async function setup() {
  const { contrato } = await crearContratoBasico(prisma, { montoAlquilerInicial: "650000.00" });
  await crearObligacionAlquiler(prisma, contrato.id);
  await materializarVencimientos(prisma, { hoy: "2026-06-03" }); // junio..septiembre
  return contrato;
}

async function crearAjuste(contratoId: string, periodo: string, anterior: string, nuevo: string) {
  return prisma.ajusteAlquiler.create({
    data: {
      contratoId,
      fechaEfectiva: new Date(periodo),
      periodoDesde: new Date(periodo),
      moneda: "ARS",
      indiceUsado: "ICL",
      coeficiente: "1.10000000",
      montoAnterior: anterior,
      montoNuevo: nuevo,
      aplicado: false,
    },
  });
}

describe("eliminarAjuste", () => {
  it("eliminar un aplicado revierte los alquileres impagos al monto sin él", async () => {
    const contrato = await setup();
    const a = await crearAjuste(contrato.id, "2026-07-01", "650000.00", "715000.00");
    await aplicarAjuste(prisma, { ajusteId: a.id }); // julio.. = 715000

    const r = await eliminarAjuste(prisma, { ajusteId: a.id });

    expect(r.revertidos).toBe(3);
    expect(await prisma.ajusteAlquiler.findUnique({ where: { id: a.id } })).toBeNull();
    expect(await montos(contrato.id)).toEqual(["650000", "650000", "650000", "650000"]);
  });

  it("eliminar una propuesta pendiente no toca vencimientos", async () => {
    const contrato = await setup();
    const a = await crearAjuste(contrato.id, "2026-07-01", "650000.00", "715000.00");

    const r = await eliminarAjuste(prisma, { ajusteId: a.id });

    expect(r.revertidos).toBe(0);
    expect(await montos(contrato.id)).toEqual(["650000", "650000", "650000", "650000"]);
  });

  it("eliminar el último de la cadena revierte al ajuste anterior, no al inicial", async () => {
    const contrato = await setup();
    const a1 = await crearAjuste(contrato.id, "2026-07-01", "650000.00", "715000.00");
    await aplicarAjuste(prisma, { ajusteId: a1.id }); // julio.. = 715000
    const a2 = await crearAjuste(contrato.id, "2026-08-01", "715000.00", "800000.00");
    await aplicarAjuste(prisma, { ajusteId: a2.id }); // agosto.. = 800000

    await eliminarAjuste(prisma, { ajusteId: a2.id });

    expect(await montos(contrato.id)).toEqual(["650000", "715000", "715000", "715000"]);
  });

  it("un alquiler pagado no se modifica al eliminar", async () => {
    const contrato = await setup();
    const a = await crearAjuste(contrato.id, "2026-07-01", "650000.00", "715000.00");
    await aplicarAjuste(prisma, { ajusteId: a.id });
    const julio = await prisma.vencimiento.findFirstOrThrow({
      where: { periodoLabel: "2026-07", obligacion: { tipo: "ALQUILER" } },
    });
    await registrarPago(prisma, {
      fecha: "2026-06-20",
      moneda: "ARS",
      montoTotal: "715000.00",
      medio: "TRANSFERENCIA",
      pagadoPor: "INQUILINO",
      aplicaciones: [{ vencimientoId: julio.id, monto: "715000.00" }],
    });

    await eliminarAjuste(prisma, { ajusteId: a.id });

    const julioFinal = await prisma.vencimiento.findUniqueOrThrow({ where: { id: julio.id } });
    expect(julioFinal.montoEsperado?.toString()).toBe("715000"); // pagado: intacto
    expect(julioFinal.estadoPago).toBe("PAGADO");
    const agosto = await prisma.vencimiento.findFirstOrThrow({
      where: { periodoLabel: "2026-08", obligacion: { tipo: "ALQUILER" } },
    });
    expect(agosto.montoEsperado?.toString()).toBe("650000"); // impago: revertido
  });
});
