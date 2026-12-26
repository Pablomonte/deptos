// SPEC (integración): consultas de dashboard.
// - Próximos vencimientos: dentro de N días, no pagados ni anulados.
// - En mora: vencidos y no pagados (derivado por fecha, no persistido).
// - Facturas faltantes: variables FACTURA_PENDIENTE con vencimiento cercano o pasado.
// - Comprobantes faltantes: requieren comprobante, vencidos, en PENDIENTE o RECHAZADO.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  comprobantesFaltantes,
  facturasFaltantes,
  proximosVencimientos,
  vencimientosEnMora,
} from "@/domain/consultas";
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

// Materializamos con hoy=2026-06-03 (vencimientos: alquiler día 10, edenor día 20)
// y consultamos desde distintos "hoy" para simular el paso del tiempo.
async function setup() {
  const { inmueble, contrato } = await crearContratoBasico(prisma);
  await crearObligacionAlquiler(prisma, contrato.id);
  await crearObligacionVariable(prisma, contrato.id, { requiereComprobante: true });
  await materializarVencimientos(prisma, { hoy: "2026-06-03" });
  return { inmueble, contrato };
}

describe("proximosVencimientos", () => {
  it("lista lo que vence dentro de N días con datos de inmueble y tipo", async () => {
    const { inmueble } = await setup();

    const proximos = await proximosVencimientos(prisma, { hoy: "2026-06-03", dias: 10 });
    // alquiler 06-10 y edenor 06-20 quedan a ≤10 días? edenor no (17 días)
    expect(proximos).toHaveLength(1);
    expect(proximos[0].tipo).toBe("ALQUILER");
    expect(proximos[0].inmuebleAlias).toBe(inmueble.alias);
    expect(proximos[0].fechaVencimiento).toBe("2026-06-10");
  });

  it("excluye pagados", async () => {
    await setup();
    const v = await prisma.vencimiento.findFirstOrThrow({
      where: { periodoLabel: "2026-06", obligacion: { tipo: "ALQUILER" } },
    });
    await registrarPago(prisma, {
      fecha: "2026-06-03",
      moneda: "ARS",
      montoTotal: "650000.00",
      medio: "TRANSFERENCIA",
      pagadoPor: "INQUILINO",
      aplicaciones: [{ vencimientoId: v.id, monto: "650000.00" }],
    });

    const proximos = await proximosVencimientos(prisma, { hoy: "2026-06-03", dias: 10 });
    expect(proximos).toHaveLength(0);
  });

  it("ordena por fecha ascendente", async () => {
    await setup();
    const proximos = await proximosVencimientos(prisma, { hoy: "2026-06-03", dias: 40 });
    const fechas = proximos.map((p) => p.fechaVencimiento);
    expect(fechas).toEqual([...fechas].sort());
    expect(proximos.length).toBeGreaterThanOrEqual(2);
  });
});

describe("vencimientosEnMora", () => {
  it("lo no pagado queda en mora recién pasado el vencimiento", async () => {
    await setup();

    expect(await vencimientosEnMora(prisma, { hoy: "2026-06-10" })).toHaveLength(0); // el mismo día no
    const mora = await vencimientosEnMora(prisma, { hoy: "2026-06-11" });
    expect(mora).toHaveLength(1);
    expect(mora[0].tipo).toBe("ALQUILER");
  });

  it("un pago parcial sigue en mora; el total la limpia", async () => {
    await setup();
    const v = await prisma.vencimiento.findFirstOrThrow({
      where: { periodoLabel: "2026-06", obligacion: { tipo: "ALQUILER" } },
    });

    await registrarPago(prisma, {
      fecha: "2026-06-12",
      moneda: "ARS",
      montoTotal: "300000.00",
      medio: "TRANSFERENCIA",
      pagadoPor: "INQUILINO",
      aplicaciones: [{ vencimientoId: v.id, monto: "300000.00" }],
    });
    expect(await vencimientosEnMora(prisma, { hoy: "2026-06-15" })).toHaveLength(1);

    await registrarPago(prisma, {
      fecha: "2026-06-16",
      moneda: "ARS",
      montoTotal: "350000.00",
      medio: "TRANSFERENCIA",
      pagadoPor: "INQUILINO",
      aplicaciones: [{ vencimientoId: v.id, monto: "350000.00" }],
    });
    expect(await vencimientosEnMora(prisma, { hoy: "2026-06-17" })).toHaveLength(0);
  });
});

describe("facturasFaltantes", () => {
  it("variable sin factura aparece cuando el vencimiento está cerca", async () => {
    await setup();

    // edenor vence 06-20; con 10 días de anticipación aparece desde el 06-10
    expect(await facturasFaltantes(prisma, { hoy: "2026-06-05", diasAnticipacion: 10 })).toHaveLength(0);
    const faltantes = await facturasFaltantes(prisma, { hoy: "2026-06-12", diasAnticipacion: 10 });
    expect(faltantes.map((f) => f.tipo)).toEqual(["EDENOR"]);
  });

  it("desaparece al registrar la factura", async () => {
    await setup();
    const v = await prisma.vencimiento.findFirstOrThrow({
      where: { periodoLabel: "2026-06", obligacion: { tipo: "EDENOR" } },
    });
    const { registrarFactura } = await import("@/domain/facturas");
    await registrarFactura(prisma, { vencimientoId: v.id, montoFacturado: "48200.50" });

    expect(await facturasFaltantes(prisma, { hoy: "2026-06-12", diasAnticipacion: 10 })).toHaveLength(0);
  });
});

describe("comprobantesFaltantes", () => {
  it("vencido + requiere comprobante + PENDIENTE → faltante", async () => {
    await setup();

    expect(await comprobantesFaltantes(prisma, { hoy: "2026-06-20" })).toHaveLength(0); // aún no venció
    const faltantes = await comprobantesFaltantes(prisma, { hoy: "2026-06-21" });
    expect(faltantes.map((f) => f.tipo)).toEqual(["EDENOR"]);
  });

  it("RECHAZADO también cuenta como faltante", async () => {
    await setup();
    const v = await prisma.vencimiento.findFirstOrThrow({
      where: { obligacion: { tipo: "EDENOR" } },
    });
    await prisma.vencimiento.update({
      where: { id: v.id },
      data: { comprobanteEstado: "RECHAZADO" },
    });

    const faltantes = await comprobantesFaltantes(prisma, { hoy: "2026-06-21" });
    expect(faltantes).toHaveLength(1);
  });

  it("PRESENTADO/VERIFICADO no cuentan", async () => {
    await setup();
    const v = await prisma.vencimiento.findFirstOrThrow({
      where: { obligacion: { tipo: "EDENOR" } },
    });
    await prisma.vencimiento.update({
      where: { id: v.id },
      data: { comprobanteEstado: "PRESENTADO" },
    });

    expect(await comprobantesFaltantes(prisma, { hoy: "2026-06-21" })).toHaveLength(0);
  });
});
