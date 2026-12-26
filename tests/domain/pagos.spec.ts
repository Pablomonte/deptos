// SPEC (integración): registrar pagos con aplicaciones.
// Reglas (plan auditado):
// - Un pago puede cubrir varios vencimientos (alquiler + servicios juntos).
// - Σ aplicaciones ≤ montoTotal del pago; todo en una transacción.
// - La moneda de cada aplicación debe coincidir con la del vencimiento y la del pago.
// - estadoPago se RECALCULA desde la Σ de aplicaciones (nunca a mano).
// - Vencimiento variable sin factura: nunca pasa a PAGADO.
// - No se puede aplicar a un vencimiento ANULADO.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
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

async function setupVencimientos() {
  const { contrato } = await crearContratoBasico(prisma);
  await crearObligacionAlquiler(prisma, contrato.id);
  await crearObligacionVariable(prisma, contrato.id); // EDENOR variable, sin factura
  await materializarVencimientos(prisma, { hoy: HOY });

  const alquilerJunio = await prisma.vencimiento.findFirstOrThrow({
    where: { periodoLabel: "2026-06", obligacion: { tipo: "ALQUILER" } },
  });
  const edenorJunio = await prisma.vencimiento.findFirstOrThrow({
    where: { periodoLabel: "2026-06", obligacion: { tipo: "EDENOR" } },
  });
  return { contrato, alquilerJunio, edenorJunio };
}

describe("registrarPago", () => {
  it("un pago cubre alquiler completo + luz parcial; estados recalculados", async () => {
    const { alquilerJunio, edenorJunio } = await setupVencimientos();

    await registrarPago(prisma, {
      fecha: HOY,
      moneda: "ARS",
      montoTotal: "700000.00",
      medio: "TRANSFERENCIA",
      pagadoPor: "INQUILINO",
      aplicaciones: [
        { vencimientoId: alquilerJunio.id, monto: "650000.00" },
        { vencimientoId: edenorJunio.id, monto: "50000.00" },
      ],
    });

    const alquiler = await prisma.vencimiento.findUniqueOrThrow({ where: { id: alquilerJunio.id } });
    const edenor = await prisma.vencimiento.findUniqueOrThrow({ where: { id: edenorJunio.id } });
    expect(alquiler.estadoPago).toBe("PAGADO");
    expect(edenor.estadoPago).toBe("PARCIAL"); // sin factura: nunca PAGADO
  });

  it("rechaza Σ aplicaciones > montoTotal y no persiste nada", async () => {
    const { alquilerJunio } = await setupVencimientos();

    await expect(
      registrarPago(prisma, {
        fecha: HOY,
        moneda: "ARS",
        montoTotal: "100000.00",
        medio: "TRANSFERENCIA",
        pagadoPor: "INQUILINO",
        aplicaciones: [{ vencimientoId: alquilerJunio.id, monto: "650000.00" }],
      }),
    ).rejects.toThrow(/aplicaciones.*excede|excede.*total/i);

    expect(await prisma.pago.count()).toBe(0);
    expect(await prisma.pagoAplicacion.count()).toBe(0);
  });

  it("rechaza moneda distinta a la del vencimiento", async () => {
    const { alquilerJunio } = await setupVencimientos();

    await expect(
      registrarPago(prisma, {
        fecha: HOY,
        moneda: "USD",
        montoTotal: "1000.00",
        medio: "TRANSFERENCIA",
        pagadoPor: "INQUILINO",
        aplicaciones: [{ vencimientoId: alquilerJunio.id, monto: "1000.00" }],
      }),
    ).rejects.toThrow(/moneda/i);

    expect(await prisma.pago.count()).toBe(0);
  });

  it("pagos sucesivos completan un vencimiento: PARCIAL → PAGADO", async () => {
    const { alquilerJunio } = await setupVencimientos();

    await registrarPago(prisma, {
      fecha: HOY,
      moneda: "ARS",
      montoTotal: "300000.00",
      medio: "TRANSFERENCIA",
      pagadoPor: "INQUILINO",
      aplicaciones: [{ vencimientoId: alquilerJunio.id, monto: "300000.00" }],
    });
    let v = await prisma.vencimiento.findUniqueOrThrow({ where: { id: alquilerJunio.id } });
    expect(v.estadoPago).toBe("PARCIAL");

    await registrarPago(prisma, {
      fecha: HOY,
      moneda: "ARS",
      montoTotal: "350000.00",
      medio: "EFECTIVO",
      pagadoPor: "INQUILINO",
      aplicaciones: [{ vencimientoId: alquilerJunio.id, monto: "350000.00" }],
    });
    v = await prisma.vencimiento.findUniqueOrThrow({ where: { id: alquilerJunio.id } });
    expect(v.estadoPago).toBe("PAGADO");
  });

  it("al facturar el variable, el estado se recalcula contra el monto real", async () => {
    const { edenorJunio } = await setupVencimientos();

    await registrarPago(prisma, {
      fecha: HOY,
      moneda: "ARS",
      montoTotal: "50000.00",
      medio: "TRANSFERENCIA",
      pagadoPor: "INQUILINO",
      aplicaciones: [{ vencimientoId: edenorJunio.id, monto: "50000.00" }],
    });

    // llega la factura real por el mismo monto
    const { registrarFactura } = await import("@/domain/facturas");
    await registrarFactura(prisma, {
      vencimientoId: edenorJunio.id,
      montoFacturado: "50000.00",
    });

    const v = await prisma.vencimiento.findUniqueOrThrow({ where: { id: edenorJunio.id } });
    expect(v.estadoPago).toBe("PAGADO");
    expect(v.estadoFactura).toBe("FACTURADO");
    expect(v.facturaRecibida).toBe(true);
  });

  it("rechaza aplicar a un vencimiento ANULADO", async () => {
    const { alquilerJunio } = await setupVencimientos();
    await prisma.vencimiento.update({
      where: { id: alquilerJunio.id },
      data: { estadoPago: "ANULADO", anulacionMotivo: "test" },
    });

    await expect(
      registrarPago(prisma, {
        fecha: HOY,
        moneda: "ARS",
        montoTotal: "650000.00",
        medio: "TRANSFERENCIA",
        pagadoPor: "INQUILINO",
        aplicaciones: [{ vencimientoId: alquilerJunio.id, monto: "650000.00" }],
      }),
    ).rejects.toThrow(/anulado/i);
  });
});

describe("registrarFactura", () => {
  it("actualiza fechaVencimiento si la factura real trae otra fecha", async () => {
    const { edenorJunio } = await setupVencimientos();
    const { registrarFactura } = await import("@/domain/facturas");

    await registrarFactura(prisma, {
      vencimientoId: edenorJunio.id,
      montoFacturado: "48200.50",
      fechaVencimiento: "2026-06-25", // la estimada era 2026-06-20
    });

    const v = await prisma.vencimiento.findUniqueOrThrow({ where: { id: edenorJunio.id } });
    expect(v.fechaVencimiento.toISOString().slice(0, 10)).toBe("2026-06-25");
    expect(v.montoFacturado?.toString()).toBe("48200.5");
  });

  it("rechaza montoFacturado <= 0", async () => {
    const { edenorJunio } = await setupVencimientos();
    const { registrarFactura } = await import("@/domain/facturas");

    await expect(
      registrarFactura(prisma, { vencimientoId: edenorJunio.id, montoFacturado: "0" }),
    ).rejects.toThrow(/monto/i);
  });
});
