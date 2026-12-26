// SPEC (integración): materialización de vencimientos.
// Reglas (plan auditado):
// - Job idempotente: re-correr no duplica (UNIQUE obligacionId+periodoDesde).
// - Solo contratos VIGENTES y obligaciones activas, dentro de su vigencia.
// - Horizonte configurable por periodicidad (mensual 3 meses, etc.).
// - Snapshots copiados de la plantilla (pagadorOperativo, aCargoDe, requiereComprobante).
// - VARIABLE → montoEsperado NULL (el estimado es solo informativo) + FACTURA_PENDIENTE.
// - ALQUILER → montoEsperado = monto vigente (encadena ajustes aplicados) + NO_APLICA.
// - comprobanteEstado inicial: PENDIENTE si requiere, NO_REQUIERE si no.
// - No materializar más allá del fin del contrato.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { crearVencimientoDePeriodo, materializarVencimientos } from "@/domain/materializacion";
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

describe("materializarVencimientos", () => {
  it("mensual: genera los períodos del horizonte (incluye el actual)", async () => {
    const { contrato } = await crearContratoBasico(prisma);
    await crearObligacionAlquiler(prisma, contrato.id);

    const res = await materializarVencimientos(prisma, { hoy: HOY });
    expect(res.creados).toBe(4); // 2026-06 .. 2026-09 (horizonte mensual 3 meses)

    const vencimientos = await prisma.vencimiento.findMany({ orderBy: { periodoDesde: "asc" } });
    expect(vencimientos.map((v) => v.periodoLabel)).toEqual([
      "2026-06",
      "2026-07",
      "2026-08",
      "2026-09",
    ]);
    expect(vencimientos[0].fechaVencimiento.toISOString().slice(0, 10)).toBe("2026-06-10");
  });

  it("es idempotente: re-correr no crea duplicados", async () => {
    const { contrato } = await crearContratoBasico(prisma);
    await crearObligacionAlquiler(prisma, contrato.id);

    await materializarVencimientos(prisma, { hoy: HOY });
    const segunda = await materializarVencimientos(prisma, { hoy: HOY });

    expect(segunda.creados).toBe(0);
    expect(await prisma.vencimiento.count()).toBe(4);
  });

  it("copia snapshots de la plantilla y setea comprobanteEstado inicial", async () => {
    const { contrato } = await crearContratoBasico(prisma);
    await crearObligacionVariable(prisma, contrato.id, { requiereComprobante: true });

    await materializarVencimientos(prisma, { hoy: HOY });
    const v = await prisma.vencimiento.findFirstOrThrow();

    expect(v.pagadorOperativo).toBe("INQUILINO");
    expect(v.aCargoDe).toBe("INQUILINO");
    expect(v.requiereComprobante).toBe(true);
    expect(v.comprobanteEstado).toBe("PENDIENTE");
  });

  it("VARIABLE → montoEsperado NULL aunque haya estimado, y FACTURA_PENDIENTE", async () => {
    const { contrato } = await crearContratoBasico(prisma);
    await crearObligacionVariable(prisma, contrato.id, { montoEstimado: "40000.00" });

    await materializarVencimientos(prisma, { hoy: HOY });
    const v = await prisma.vencimiento.findFirstOrThrow();

    expect(v.montoEsperado).toBeNull();
    expect(v.estadoFactura).toBe("FACTURA_PENDIENTE");
  });

  it("ALQUILER → monto vigente con ajustes aplicados, y NO_APLICA", async () => {
    const { contrato } = await crearContratoBasico(prisma);
    await crearObligacionAlquiler(prisma, contrato.id);
    // Ajuste confirmado que rige desde julio
    await prisma.ajusteAlquiler.create({
      data: {
        contratoId: contrato.id,
        fechaEfectiva: new Date("2026-07-01"),
        periodoDesde: new Date("2026-07-01"),
        moneda: "ARS",
        indiceUsado: "ICL",
        montoAnterior: "650000.00",
        montoNuevo: "754824.10",
        aplicado: true,
      },
    });

    await materializarVencimientos(prisma, { hoy: HOY });
    const vencimientos = await prisma.vencimiento.findMany({ orderBy: { periodoDesde: "asc" } });

    expect(vencimientos[0].estadoFactura).toBe("NO_APLICA");
    expect(vencimientos[0].montoEsperado?.toString()).toBe("650000"); // junio: pre-ajuste
    expect(vencimientos[1].montoEsperado?.toString()).toBe("754824.1"); // julio: ajustado
  });

  it("ignora contratos BORRADOR y obligaciones inactivas", async () => {
    const { contrato: borrador } = await crearContratoBasico(prisma, { estado: "BORRADOR" });
    await crearObligacionAlquiler(prisma, borrador.id);

    const { contrato: vigente } = await crearContratoBasico(prisma);
    const obligacion = await crearObligacionAlquiler(prisma, vigente.id);
    await prisma.obligacionRecurrente.update({
      where: { id: obligacion.id },
      data: { activa: false },
    });

    const res = await materializarVencimientos(prisma, { hoy: HOY });
    expect(res.creados).toBe(0);
  });

  it("no genera períodos que empiezan después del fin del contrato", async () => {
    const { contrato } = await crearContratoBasico(prisma, { fechaFin: "2026-07-15" });
    await crearObligacionAlquiler(prisma, contrato.id);

    await materializarVencimientos(prisma, { hoy: HOY });
    const labels = (await prisma.vencimiento.findMany({ orderBy: { periodoDesde: "asc" } })).map(
      (v) => v.periodoLabel,
    );
    expect(labels).toEqual(["2026-06", "2026-07"]); // agosto empezaría después del fin
  });

  it("bimestral: períodos de dos meses anclados al contrato, día clampado", async () => {
    const { contrato } = await crearContratoBasico(prisma);
    await crearObligacionVariable(prisma, contrato.id, {
      tipo: "AYSA",
      periodicidad: "BIMESTRAL",
    });

    await materializarVencimientos(prisma, { hoy: HOY });
    const vencimientos = await prisma.vencimiento.findMany({ orderBy: { periodoDesde: "asc" } });

    // ancla 2026-04-01; hoy (2026-06-03) cae en 06/07; horizonte bimestral = 4 meses
    // (hasta 2026-10-03): se incluye todo período que EMPIEZA dentro del horizonte,
    // por eso 10/11 (desde 2026-10-01) también entra. 04/05 ya pasó: no se materializa.
    expect(vencimientos.map((v) => v.periodoLabel)).toEqual([
      "2026-06/07",
      "2026-08/09",
      "2026-10/11",
    ]);
  });

  it("registra la corrida en JobRun", async () => {
    const { contrato } = await crearContratoBasico(prisma);
    await crearObligacionAlquiler(prisma, contrato.id);

    await materializarVencimientos(prisma, { hoy: HOY });
    const run = await prisma.jobRun.findFirstOrThrow({ where: { job: "materializar_vencimientos" } });
    expect(run.estado).toBe("OK");
    expect(run.fin).not.toBeNull();
  });
});

describe("crearVencimientoDePeriodo (carga de factura vencida)", () => {
  it("crea el vencimiento de un período pasado con snapshots y FACTURA_PENDIENTE", async () => {
    // contrato inicia 2026-04-01; creamos el período pasado 2026-04 (no materializado)
    const { contrato } = await crearContratoBasico(prisma);
    const obligacion = await crearObligacionVariable(prisma, contrato.id, {
      requiereComprobante: true,
    });

    const { id, creado } = await crearVencimientoDePeriodo(prisma, {
      obligacionId: obligacion.id,
      periodoDesde: "2026-04-01",
    });
    expect(creado).toBe(true);

    const v = await prisma.vencimiento.findUniqueOrThrow({ where: { id } });
    expect(v.periodoLabel).toBe("2026-04");
    expect(v.fechaVencimiento.toISOString().slice(0, 10)).toBe("2026-04-20"); // diaVencimiento 20
    expect(v.estadoFactura).toBe("FACTURA_PENDIENTE");
    expect(v.montoEsperado).toBeNull(); // VARIABLE
    expect(v.pagadorOperativo).toBe("INQUILINO");
    expect(v.requiereComprobante).toBe(true);
    expect(v.comprobanteEstado).toBe("PENDIENTE");
  });

  it("es idempotente: si el período ya tiene vencimiento, devuelve el existente sin duplicar", async () => {
    const { contrato } = await crearContratoBasico(prisma);
    const obligacion = await crearObligacionVariable(prisma, contrato.id);

    const primera = await crearVencimientoDePeriodo(prisma, {
      obligacionId: obligacion.id,
      periodoDesde: "2026-04-01",
    });
    const segunda = await crearVencimientoDePeriodo(prisma, {
      obligacionId: obligacion.id,
      periodoDesde: "2026-04-01",
    });

    expect(segunda.creado).toBe(false);
    expect(segunda.id).toBe(primera.id);
    expect(await prisma.vencimiento.count()).toBe(1);
  });
});
