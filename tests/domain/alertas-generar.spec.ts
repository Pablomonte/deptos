// SPEC (integración): generación de alertas.
// Reglas (plan auditado):
// - Una Alerta por (refTipo, refId, tipo, CANAL): el UNIQUE incluye canal para
//   poder mandar Email Y Telegram del mismo evento. Re-correr no duplica.
// - VENCIMIENTO_PROXIMO: programada a fechaVencimiento - diasAlertaPrevia (de la obligación).
// - VENCIDO / COMPROBANTE_FALTANTE: programadas a hoy cuando se detectan.
// - FACTURA_FALTANTE: variable sin factura con vencimiento a ≤ diasAnticipacion.
// - Nada para vencimientos PAGADOS o ANULADOS.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { generarAlertas } from "@/domain/alertas";
import { materializarVencimientos } from "@/domain/materializacion";
import { registrarPago } from "@/domain/pagos";
import { createTestClient, truncateAll } from "../helpers/db";
import {
  crearContratoBasico,
  crearObligacionAlquiler,
  crearObligacionVariable,
} from "../helpers/fixtures";

const prisma = createTestClient();
const CANALES = ["EMAIL", "TELEGRAM"] as const;

beforeEach(() => truncateAll(prisma));
afterAll(() => prisma.$disconnect());

// alquiler vence 2026-06-10 (diasAlertaPrevia 5 → programada 06-05);
// edenor variable vence 2026-06-20, requiere comprobante
async function setup() {
  const { contrato } = await crearContratoBasico(prisma);
  await crearObligacionAlquiler(prisma, contrato.id);
  await crearObligacionVariable(prisma, contrato.id, { requiereComprobante: true });
  await materializarVencimientos(prisma, { hoy: "2026-06-03" });
  return { contrato };
}

describe("generarAlertas — VENCIMIENTO_PROXIMO", () => {
  it("crea una alerta por canal, programada a vencimiento - diasAlertaPrevia", async () => {
    await setup();
    await generarAlertas(prisma, { hoy: "2026-06-03", canales: [...CANALES] });

    const alquilerJunio = await prisma.vencimiento.findFirstOrThrow({
      where: { periodoLabel: "2026-06", obligacion: { tipo: "ALQUILER" } },
    });
    const alertas = await prisma.alerta.findMany({
      where: { refId: alquilerJunio.id, tipo: "VENCIMIENTO_PROXIMO" },
    });
    expect(alertas).toHaveLength(2); // EMAIL + TELEGRAM
    expect(new Set(alertas.map((a) => a.canal))).toEqual(new Set(CANALES));
    for (const a of alertas) {
      expect(a.fechaProgramada.toISOString().slice(0, 10)).toBe("2026-06-05");
      expect(a.estado).toBe("PENDIENTE");
      expect(a.mensaje).toMatch(/ALQUILER/);
      expect(a.mensaje).toMatch(/2026-06-10/);
    }
  });

  it("es idempotente", async () => {
    await setup();
    await generarAlertas(prisma, { hoy: "2026-06-03", canales: [...CANALES] });
    const antes = await prisma.alerta.count();
    const res = await generarAlertas(prisma, { hoy: "2026-06-03", canales: [...CANALES] });
    expect(res.creadas).toBe(0);
    expect(await prisma.alerta.count()).toBe(antes);
  });

  it("no genera para vencimientos pagados", async () => {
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

    await generarAlertas(prisma, { hoy: "2026-06-03", canales: ["EMAIL"] });
    expect(
      await prisma.alerta.count({ where: { refId: v.id, tipo: "VENCIMIENTO_PROXIMO" } }),
    ).toBe(0);
  });
});

describe("generarAlertas — VENCIDO", () => {
  it("se crea recién pasado el vencimiento, programada a hoy", async () => {
    await setup();

    await generarAlertas(prisma, { hoy: "2026-06-10", canales: ["EMAIL"] });
    expect(await prisma.alerta.count({ where: { tipo: "VENCIDO" } })).toBe(0);

    await generarAlertas(prisma, { hoy: "2026-06-11", canales: ["EMAIL"] });
    const vencidas = await prisma.alerta.findMany({ where: { tipo: "VENCIDO" } });
    expect(vencidas).toHaveLength(1); // solo el alquiler venció
    expect(vencidas[0].fechaProgramada.toISOString().slice(0, 10)).toBe("2026-06-11");
  });
});

describe("generarAlertas — COMPROBANTE_FALTANTE", () => {
  it("vencido + requiere comprobante + PENDIENTE → alerta", async () => {
    await setup();
    await generarAlertas(prisma, { hoy: "2026-06-21", canales: ["EMAIL"] });

    const faltantes = await prisma.alerta.findMany({ where: { tipo: "COMPROBANTE_FALTANTE" } });
    expect(faltantes).toHaveLength(1); // edenor (venció 06-20, sin comprobante)
    expect(faltantes[0].mensaje).toMatch(/comprobante/i);
  });
});

describe("generarAlertas — FACTURA_FALTANTE", () => {
  it("variable sin factura con vencimiento cercano → alerta", async () => {
    await setup();

    let res = await generarAlertas(prisma, {
      hoy: "2026-06-05",
      canales: ["EMAIL"],
      diasAnticipacionFactura: 10,
    });
    expect(await prisma.alerta.count({ where: { tipo: "FACTURA_FALTANTE" } })).toBe(0);

    res = await generarAlertas(prisma, {
      hoy: "2026-06-12",
      canales: ["EMAIL"],
      diasAnticipacionFactura: 10,
    });
    expect(res.creadas).toBeGreaterThan(0);
    const alertas = await prisma.alerta.findMany({ where: { tipo: "FACTURA_FALTANTE" } });
    expect(alertas).toHaveLength(1); // edenor
    expect(alertas[0].mensaje).toMatch(/factura/i);
  });
});
