// SPEC (integración): reportes.
// - Resumen por inmueble en un rango (por fecha de vencimiento), separado por
//   aCargoDe: lo que soporta el inquilino vs el propietario. Esto habilita la
//   liquidación de gastos adelantados (pagadorOperativo=PROPIETARIO pero
//   aCargoDe=INQUILINO, ej. expensas).
// - Esperado = montoFacturado ?? montoEsperado (NULL si desconocido, no 0).
// - Deuda por contrato: Σ saldos de vencidos no pagados.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { deudaPorContrato, resumenPorInmueble } from "@/domain/reportes";
import { registrarFactura } from "@/domain/facturas";
import { materializarVencimientos } from "@/domain/materializacion";
import { registrarPago } from "@/domain/pagos";
import { createTestClient, truncateAll } from "../helpers/db";
import { crearContratoBasico, crearObligacionAlquiler } from "../helpers/fixtures";

const prisma = createTestClient();
const JUNIO = { desde: "2026-06-01", hasta: "2026-06-30" };

beforeEach(() => truncateAll(prisma));
afterAll(() => prisma.$disconnect());

async function setup() {
  const { inmueble, contrato } = await crearContratoBasico(prisma);
  await crearObligacionAlquiler(prisma, contrato.id); // 650000, aCargoDe INQUILINO
  // Expensas: paga el PROPIETARIO pero las soporta el INQUILINO → liquidación
  const expensas = await prisma.obligacionRecurrente.create({
    data: {
      contratoId: contrato.id,
      tipo: "EXPENSAS",
      pagadorOperativo: "PROPIETARIO",
      aCargoDe: "INQUILINO",
      montoTipo: "VARIABLE",
      moneda: "ARS",
      periodicidad: "MENSUAL",
      diaVencimiento: 10,
    },
  });
  await materializarVencimientos(prisma, { hoy: "2026-06-03" });
  return { inmueble, contrato, expensas };
}

describe("resumenPorInmueble", () => {
  it("separa esperado/pagado/saldo por aCargoDe y pagadorOperativo", async () => {
    const { inmueble, contrato } = await setup();

    const vAlquiler = await prisma.vencimiento.findFirstOrThrow({
      where: { periodoLabel: "2026-06", obligacion: { tipo: "ALQUILER" } },
    });
    const vExpensas = await prisma.vencimiento.findFirstOrThrow({
      where: { periodoLabel: "2026-06", obligacion: { tipo: "EXPENSAS" } },
    });
    await registrarFactura(prisma, { vencimientoId: vExpensas.id, montoFacturado: "120000.00" });
    // el propietario paga las expensas (las adelantó)
    await registrarPago(prisma, {
      fecha: "2026-06-05",
      moneda: "ARS",
      montoTotal: "120000.00",
      medio: "TRANSFERENCIA",
      pagadoPor: "PROPIETARIO",
      aplicaciones: [{ vencimientoId: vExpensas.id, monto: "120000.00" }],
    });
    // el inquilino paga parte del alquiler
    await registrarPago(prisma, {
      fecha: "2026-06-08",
      moneda: "ARS",
      montoTotal: "300000.00",
      medio: "TRANSFERENCIA",
      pagadoPor: "INQUILINO",
      aplicaciones: [{ vencimientoId: vAlquiler.id, monto: "300000.00" }],
    });

    const resumen = await resumenPorInmueble(prisma, JUNIO);
    expect(resumen).toHaveLength(1);
    const r = resumen[0];
    expect(r.inmuebleAlias).toBe(inmueble.alias);
    expect(r.contratoId).toBe(contrato.id);

    const aCargoInquilino = r.lineas.filter((l) => l.aCargoDe === "INQUILINO");
    expect(aCargoInquilino).toHaveLength(2); // alquiler + expensas

    const expensas = r.lineas.find((l) => l.tipo === "EXPENSAS")!;
    expect(expensas.aCargoDe).toBe("INQUILINO");
    expect(expensas.pagadorOperativo).toBe("PROPIETARIO");
    expect(expensas.esperado).toBe("120000.00");
    expect(expensas.pagado).toBe("120000.00");
    expect(expensas.saldo).toBe("0.00");

    const alquiler = r.lineas.find((l) => l.tipo === "ALQUILER")!;
    expect(alquiler.esperado).toBe("650000.00");
    expect(alquiler.pagado).toBe("300000.00");
    expect(alquiler.saldo).toBe("350000.00");

    // total a liquidar al inquilino: lo aCargoDe=INQUILINO que pagó el propietario
    expect(r.aLiquidarAlInquilino).toBe("120000.00");
  });

  it("variable sin factura: esperado null, no 0", async () => {
    await setup();
    const resumen = await resumenPorInmueble(prisma, JUNIO);
    const expensas = resumen[0].lineas.find((l) => l.tipo === "EXPENSAS")!;
    expect(expensas.esperado).toBeNull();
    expect(expensas.pagado).toBe("0.00");
    expect(expensas.saldo).toBeNull(); // sin objetivo no hay saldo calculable
  });

  it("excluye vencimientos ANULADOS", async () => {
    await setup();
    await prisma.vencimiento.updateMany({
      where: { obligacion: { tipo: "EXPENSAS" } },
      data: { estadoPago: "ANULADO", anulacionMotivo: "test" },
    });
    const resumen = await resumenPorInmueble(prisma, JUNIO);
    expect(resumen[0].lineas.map((l) => l.tipo)).toEqual(["ALQUILER"]);
  });
});

describe("deudaPorContrato", () => {
  it("suma saldos de vencidos no pagados; lo no vencido no es deuda", async () => {
    const { contrato } = await setup();

    // al 2026-06-09 nada venció
    expect(await deudaPorContrato(prisma, { hoy: "2026-06-09" })).toHaveLength(0);

    // al 2026-06-11 venció el alquiler (650000) y las expensas (sin factura: no computan monto)
    const deuda = await deudaPorContrato(prisma, { hoy: "2026-06-11" });
    expect(deuda).toHaveLength(1);
    expect(deuda[0].contratoId).toBe(contrato.id);
    expect(deuda[0].deuda).toBe("650000.00");
    expect(deuda[0].vencimientosImpagos).toBe(2); // alquiler + expensas vencidas
  });

  it("pago parcial reduce la deuda", async () => {
    const { contrato } = await setup();
    const v = await prisma.vencimiento.findFirstOrThrow({
      where: { periodoLabel: "2026-06", obligacion: { tipo: "ALQUILER" } },
    });
    await registrarPago(prisma, {
      fecha: "2026-06-12",
      moneda: "ARS",
      montoTotal: "400000.00",
      medio: "TRANSFERENCIA",
      pagadoPor: "INQUILINO",
      aplicaciones: [{ vencimientoId: v.id, monto: "400000.00" }],
    });

    const deuda = await deudaPorContrato(prisma, { hoy: "2026-06-15" });
    expect(deuda[0].contratoId).toBe(contrato.id);
    expect(deuda[0].deuda).toBe("250000.00");
  });
});
