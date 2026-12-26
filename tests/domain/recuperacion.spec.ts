// SPEC (integración): acciones de recuperación — equivocarse sin tocar SQL.
// - eliminarPago: borra el pago y sus aplicaciones (cascade) y RECALCULA el
//   estado de los vencimientos afectados (PAGADO puede volver a SIN_PAGOS).
// - anularVencimiento: estadoPago=ANULADO + motivo; sale de deuda, reportes,
//   consultas de dashboard y no acepta más pagos. Con pagos aplicados NO se
//   puede anular (primero eliminar el pago).
// - desactivarObligacion: activa=false; no materializa más períodos; los
//   vencimientos ya creados quedan.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { vencimientosEnMora } from "@/domain/consultas";
import { materializarVencimientos } from "@/domain/materializacion";
import { registrarPago } from "@/domain/pagos";
import {
  anularVencimiento,
  desactivarObligacion,
  eliminarPago,
} from "@/domain/recuperacion";
import { deudaPorContrato } from "@/domain/reportes";
import { createTestClient, truncateAll } from "../helpers/db";
import { crearContratoBasico, crearObligacionAlquiler } from "../helpers/fixtures";

const prisma = createTestClient();
const HOY = "2026-06-03";

beforeEach(() => truncateAll(prisma));
afterAll(() => prisma.$disconnect());

async function setup() {
  const { contrato } = await crearContratoBasico(prisma);
  const obligacion = await crearObligacionAlquiler(prisma, contrato.id);
  await materializarVencimientos(prisma, { hoy: HOY });
  const junio = await prisma.vencimiento.findFirstOrThrow({
    where: { periodoLabel: "2026-06" },
  });
  return { contrato, obligacion, junio };
}

describe("eliminarPago", () => {
  it("borra pago + aplicaciones y recalcula: PAGADO vuelve a SIN_PAGOS", async () => {
    const { junio } = await setup();
    const pago = await registrarPago(prisma, {
      fecha: HOY,
      moneda: "ARS",
      montoTotal: "650000.00",
      medio: "TRANSFERENCIA",
      pagadoPor: "INQUILINO",
      aplicaciones: [{ vencimientoId: junio.id, monto: "650000.00" }],
    });
    expect((await prisma.vencimiento.findUniqueOrThrow({ where: { id: junio.id } })).estadoPago).toBe("PAGADO");

    await eliminarPago(prisma, { pagoId: pago.id });

    expect(await prisma.pago.count()).toBe(0);
    expect(await prisma.pagoAplicacion.count()).toBe(0);
    expect((await prisma.vencimiento.findUniqueOrThrow({ where: { id: junio.id } })).estadoPago).toBe("SIN_PAGOS");
  });

  it("la deuda reaparece tras eliminar el pago (reportes consistentes)", async () => {
    const { junio, contrato } = await setup();
    const pago = await registrarPago(prisma, {
      fecha: HOY,
      moneda: "ARS",
      montoTotal: "650000.00",
      medio: "TRANSFERENCIA",
      pagadoPor: "INQUILINO",
      aplicaciones: [{ vencimientoId: junio.id, monto: "650000.00" }],
    });
    expect(await deudaPorContrato(prisma, { hoy: "2026-06-15" })).toHaveLength(0);

    await eliminarPago(prisma, { pagoId: pago.id });

    const deuda = await deudaPorContrato(prisma, { hoy: "2026-06-15" });
    expect(deuda[0].contratoId).toBe(contrato.id);
    expect(deuda[0].deuda).toBe("650000.00");
  });
});

describe("anularVencimiento", () => {
  it("anula con motivo y desaparece de mora/deuda", async () => {
    const { junio } = await setup();

    await anularVencimiento(prisma, { vencimientoId: junio.id, motivo: "cargado por error" });

    const v = await prisma.vencimiento.findUniqueOrThrow({ where: { id: junio.id } });
    expect(v.estadoPago).toBe("ANULADO");
    expect(v.anulacionMotivo).toBe("cargado por error");
    expect(await vencimientosEnMora(prisma, { hoy: "2026-06-15" })).toHaveLength(0);
    expect(await deudaPorContrato(prisma, { hoy: "2026-06-15" })).toHaveLength(0);
  });

  it("no se puede anular con pagos aplicados (primero eliminar el pago)", async () => {
    const { junio } = await setup();
    await registrarPago(prisma, {
      fecha: HOY,
      moneda: "ARS",
      montoTotal: "100000.00",
      medio: "TRANSFERENCIA",
      pagadoPor: "INQUILINO",
      aplicaciones: [{ vencimientoId: junio.id, monto: "100000.00" }],
    });

    await expect(
      anularVencimiento(prisma, { vencimientoId: junio.id, motivo: "x" }),
    ).rejects.toThrow(/pagos aplicados/i);
  });

  it("un vencimiento anulado no acepta pagos", async () => {
    const { junio } = await setup();
    await anularVencimiento(prisma, { vencimientoId: junio.id, motivo: "error" });

    await expect(
      registrarPago(prisma, {
        fecha: HOY,
        moneda: "ARS",
        montoTotal: "650000.00",
        medio: "TRANSFERENCIA",
        pagadoPor: "INQUILINO",
        aplicaciones: [{ vencimientoId: junio.id, monto: "650000.00" }],
      }),
    ).rejects.toThrow(/anulado/i);
  });
});

describe("desactivarObligacion", () => {
  it("no materializa más períodos; los existentes quedan", async () => {
    const { obligacion } = await setup();
    const antes = await prisma.vencimiento.count();

    await desactivarObligacion(prisma, { obligacionId: obligacion.id });
    // intentar materializar más adelante: no agrega nada de esa obligación
    const res = await materializarVencimientos(prisma, { hoy: "2026-08-01" });

    expect(res.creados).toBe(0);
    expect(await prisma.vencimiento.count()).toBe(antes);
    expect(
      (await prisma.obligacionRecurrente.findUniqueOrThrow({ where: { id: obligacion.id } })).activa,
    ).toBe(false);
  });
});
