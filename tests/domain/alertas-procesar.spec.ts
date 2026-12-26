// SPEC (integración): procesamiento/envío de alertas.
// Reglas (plan auditado):
// - Envía PENDIENTES con fechaProgramada <= hoy (y nextRetryAt <= ahora si hay retry).
// - Éxito → ENVIADA + enviadaAt. Lo futuro no se toca.
// - Fallo → attempts++, lastError, nextRetryAt con backoff exponencial; sigue PENDIENTE.
// - Al agotar maxAttempts → DESCARTADA (con lastError).
// - Antes de enviar re-chequea la condición: si el vencimiento ya está PAGADO/ANULADO
//   (o el comprobante ya se presentó), se DESCARTA sin enviar.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { generarAlertas, procesarAlertas } from "@/domain/alertas";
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

async function setupConAlertas() {
  const { contrato } = await crearContratoBasico(prisma);
  await crearObligacionAlquiler(prisma, contrato.id);
  await crearObligacionVariable(prisma, contrato.id, { requiereComprobante: true });
  await materializarVencimientos(prisma, { hoy: "2026-06-03" });
  // alquiler: VENCIMIENTO_PROXIMO programada 2026-06-05; edenor: 2026-06-15
  await generarAlertas(prisma, { hoy: "2026-06-03", canales: ["EMAIL"] });
}

const ahora = (iso: string) => new Date(`${iso}T12:00:00.000Z`);

describe("procesarAlertas", () => {
  it("envía las que están al día y marca ENVIADA; las futuras quedan", async () => {
    await setupConAlertas();
    const enviar = vi.fn().mockResolvedValue(undefined);

    const res = await procesarAlertas(prisma, {
      ahora: ahora("2026-06-05"),
      notificadores: { EMAIL: enviar },
    });

    expect(res.enviadas).toBe(1); // la del alquiler (06-05); la de edenor (06-15) es futura
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(enviar.mock.calls[0][0]).toMatch(/ALQUILER/);

    const estados = await prisma.alerta.findMany({ orderBy: { fechaProgramada: "asc" } });
    expect(estados[0].estado).toBe("ENVIADA");
    expect(estados[0].enviadaAt).not.toBeNull();
    expect(estados[1].estado).toBe("PENDIENTE");
  });

  it("fallo → attempts/lastError/nextRetryAt con backoff; no reintenta antes de tiempo", async () => {
    await setupConAlertas();
    const enviar = vi.fn().mockRejectedValue(new Error("SMTP caído"));

    await procesarAlertas(prisma, { ahora: ahora("2026-06-05"), notificadores: { EMAIL: enviar } });

    const alerta = await prisma.alerta.findFirstOrThrow({ where: { attempts: { gt: 0 } } });
    expect(alerta.estado).toBe("PENDIENTE");
    expect(alerta.attempts).toBe(1);
    expect(alerta.lastError).toMatch(/SMTP/);
    expect(alerta.nextRetryAt!.getTime()).toBeGreaterThan(ahora("2026-06-05").getTime());

    // un minuto después: todavía dentro de la ventana de backoff → no reintenta
    enviar.mockClear();
    await procesarAlertas(prisma, {
      ahora: new Date(ahora("2026-06-05").getTime() + 60_000),
      notificadores: { EMAIL: enviar },
    });
    expect(enviar).not.toHaveBeenCalled();

    // pasada la ventana → reintenta y, si anda, ENVIADA
    enviar.mockResolvedValue(undefined);
    await procesarAlertas(prisma, {
      ahora: new Date(alerta.nextRetryAt!.getTime() + 1000),
      notificadores: { EMAIL: enviar },
    });
    const final = await prisma.alerta.findUniqueOrThrow({ where: { id: alerta.id } });
    expect(final.estado).toBe("ENVIADA");
  });

  it("al agotar maxAttempts → DESCARTADA", async () => {
    await setupConAlertas();
    const enviar = vi.fn().mockRejectedValue(new Error("permanente"));

    let cursor = ahora("2026-06-05").getTime();
    for (let i = 0; i < 3; i++) {
      await procesarAlertas(prisma, {
        ahora: new Date(cursor),
        notificadores: { EMAIL: enviar },
        maxAttempts: 3,
      });
      const a = await prisma.alerta.findFirstOrThrow({ where: { attempts: { gt: 0 } } });
      cursor = (a.nextRetryAt?.getTime() ?? cursor) + 1000;
    }

    const alerta = await prisma.alerta.findFirstOrThrow({ where: { attempts: { gte: 3 } } });
    expect(alerta.estado).toBe("DESCARTADA");
    expect(alerta.lastError).toMatch(/permanente/);
  });

  it("si la condición ya no vale (pagado) → DESCARTADA sin enviar", async () => {
    await setupConAlertas();
    const v = await prisma.vencimiento.findFirstOrThrow({
      where: { periodoLabel: "2026-06", obligacion: { tipo: "ALQUILER" } },
    });
    await registrarPago(prisma, {
      fecha: "2026-06-04",
      moneda: "ARS",
      montoTotal: "650000.00",
      medio: "TRANSFERENCIA",
      pagadoPor: "INQUILINO",
      aplicaciones: [{ vencimientoId: v.id, monto: "650000.00" }],
    });

    const enviar = vi.fn().mockResolvedValue(undefined);
    await procesarAlertas(prisma, { ahora: ahora("2026-06-05"), notificadores: { EMAIL: enviar } });

    expect(enviar).not.toHaveBeenCalled();
    const alerta = await prisma.alerta.findFirstOrThrow({
      where: { refId: v.id, tipo: "VENCIMIENTO_PROXIMO" },
    });
    expect(alerta.estado).toBe("DESCARTADA");
  });

  it("canal sin notificador configurado: la alerta queda PENDIENTE (no explota)", async () => {
    await setupConAlertas();
    await prisma.alerta.updateMany({ data: { canal: "TELEGRAM" } });

    const res = await procesarAlertas(prisma, {
      ahora: ahora("2026-06-05"),
      notificadores: { EMAIL: vi.fn() },
    });
    expect(res.enviadas).toBe(0);
    expect(await prisma.alerta.count({ where: { estado: "PENDIENTE" } })).toBeGreaterThan(0);
  });
});
