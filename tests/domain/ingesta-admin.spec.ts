// SPEC (integración): administración de la cola de ingesta.
// - DESCARTADO → REVISION (recuperar un descarte por error).
// - Borrado definitivo SOLO de descartadas; las procesadas/en revisión no se
//   borran (historial contable / cola activa).
// - analizarCandidatos: con el identificador del payload se infiere cuenta,
//   obligación y vencimientos candidatos para pre-filtrar la asignación manual.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  analizarCandidatos,
  descartarIngestas,
  eliminarIngesta,
  recuperarIngesta,
} from "@/domain/ingesta-admin";
import { materializarVencimientos } from "@/domain/materializacion";
import { createTestClient, truncateAll } from "../helpers/db";
import { crearContratoBasico, crearObligacionVariable } from "../helpers/fixtures";

const prisma = createTestClient();

beforeEach(() => truncateAll(prisma));
afterAll(() => prisma.$disconnect());

function crearIngesta(estado: "REVISION" | "PROCESADO" | "DESCARTADO", payload: object = {}) {
  return prisma.emailIngesta.create({
    data: {
      messageId: `msg-${estado}-${Math.random().toString(36).slice(2)}`,
      remitente: "x@example.com",
      asunto: "Factura",
      fecha: new Date("2026-06-01"),
      estado,
      payload,
    },
  });
}

describe("recuperarIngesta", () => {
  it("DESCARTADO vuelve a REVISION", async () => {
    const i = await crearIngesta("DESCARTADO");
    await recuperarIngesta(prisma, { ingestaId: i.id });
    expect((await prisma.emailIngesta.findUniqueOrThrow({ where: { id: i.id } })).estado).toBe("REVISION");
  });

  it("solo aplica a descartadas", async () => {
    const i = await crearIngesta("PROCESADO");
    await expect(recuperarIngesta(prisma, { ingestaId: i.id })).rejects.toThrow(/descartad/i);
  });
});

describe("descartarIngestas (en bloque)", () => {
  it("descarta solo las que están en revisión; una procesada nunca cambia", async () => {
    const a = await crearIngesta("REVISION");
    const b = await crearIngesta("PROCESADO");
    const res = await descartarIngestas(prisma, { ids: [a.id, b.id] });
    expect(res.descartadas).toBe(1);
    expect((await prisma.emailIngesta.findUniqueOrThrow({ where: { id: a.id } })).estado).toBe("DESCARTADO");
    expect((await prisma.emailIngesta.findUniqueOrThrow({ where: { id: b.id } })).estado).toBe("PROCESADO");
  });
});

describe("eliminarIngesta", () => {
  it("borra definitivamente una descartada", async () => {
    const i = await crearIngesta("DESCARTADO");
    await eliminarIngesta(prisma, { ingestaId: i.id });
    expect(await prisma.emailIngesta.findUnique({ where: { id: i.id } })).toBeNull();
  });

  it("rechaza borrar procesadas o en revisión", async () => {
    const p = await crearIngesta("PROCESADO");
    const r = await crearIngesta("REVISION");
    await expect(eliminarIngesta(prisma, { ingestaId: p.id })).rejects.toThrow(/descartad/i);
    await expect(eliminarIngesta(prisma, { ingestaId: r.id })).rejects.toThrow(/descartad/i);
    expect(await prisma.emailIngesta.count()).toBe(2);
  });
});

describe("analizarCandidatos", () => {
  it("con identificador que matchea: devuelve cuenta, obligación y solo SUS vencimientos pendientes", async () => {
    const { inmueble, contrato } = await crearContratoBasico(prisma);
    const cuenta = await prisma.cuentaServicio.create({
      data: { inmuebleId: inmueble.id, proveedor: "EDENOR", identificador: "30-1234567-8" },
    });
    const obligacion = await prisma.obligacionRecurrente.create({
      data: {
        contratoId: contrato.id,
        cuentaServicioId: cuenta.id,
        tipo: "EDENOR",
        pagadorOperativo: "INQUILINO",
        aCargoDe: "INQUILINO",
        montoTipo: "VARIABLE",
        moneda: "ARS",
        periodicidad: "MENSUAL",
        diaVencimiento: 20,
      },
    });
    // otra obligación variable de OTRA cuenta para verificar el filtro
    await crearObligacionVariable(prisma, contrato.id, { tipo: "AYSA" });
    await materializarVencimientos(prisma, { hoy: "2026-06-03" });

    const res = await analizarCandidatos(prisma, { identificador: "30 1234567 8" }, { hoy: "2026-06-03" }); // formato distinto
    expect(res.cuenta?.id).toBe(cuenta.id);
    expect(res.cuenta?.inmuebleAlias).toBe(inmueble.alias);
    expect(res.obligaciones.map((o) => o.id)).toEqual([obligacion.id]);
    expect(res.vencimientos.length).toBeGreaterThan(0);
    expect(res.vencimientos.every((v) => v.obligacionId === obligacion.id)).toBe(true);
  });

  it("ofrece los períodos pasados sin vencimiento de la obligación que matchea (carga retroactiva)", async () => {
    const { inmueble, contrato } = await crearContratoBasico(prisma); // inicia 2026-04-01
    const cuenta = await prisma.cuentaServicio.create({
      data: { inmuebleId: inmueble.id, proveedor: "METROGAS", identificador: "10000000002" },
    });
    const obligacion = await prisma.obligacionRecurrente.create({
      data: {
        contratoId: contrato.id,
        cuentaServicioId: cuenta.id,
        tipo: "METROGAS",
        pagadorOperativo: "INQUILINO",
        aCargoDe: "INQUILINO",
        montoTipo: "VARIABLE",
        moneda: "ARS",
        periodicidad: "MENSUAL",
        diaVencimiento: 10,
      },
    });
    // materializa hacia adelante desde hoy → 2026-06 en adelante; 04 y 05 quedan sin vencimiento
    await materializarVencimientos(prisma, { hoy: "2026-06-03" });

    const res = await analizarCandidatos(prisma, { identificador: "10000000002" }, { hoy: "2026-06-03" });
    // del inicio del contrato (2026-04) hasta hoy, lo no materializado, más reciente primero
    expect(res.periodosPasados.map((p) => p.periodoLabel)).toEqual(["2026-05", "2026-04"]);
    expect(res.periodosPasados.every((p) => p.obligacionId === obligacion.id)).toBe(true);
    expect(res.periodosPasados[0].fechaVencimiento).toBe("2026-05-10"); // diaVencimiento 10
  });

  it("sin cuenta que matchee: no propone períodos pasados", async () => {
    const { contrato } = await crearContratoBasico(prisma);
    await crearObligacionVariable(prisma, contrato.id);
    await materializarVencimientos(prisma, { hoy: "2026-06-03" });

    const res = await analizarCandidatos(prisma, { identificador: "999999" }, { hoy: "2026-06-03" });
    expect(res.periodosPasados).toEqual([]);
  });

  it("sin match: cuenta null y todos los vencimientos FACTURA_PENDIENTE como candidatos", async () => {
    const { contrato } = await crearContratoBasico(prisma);
    await crearObligacionVariable(prisma, contrato.id);
    await materializarVencimientos(prisma, { hoy: "2026-06-03" });

    const res = await analizarCandidatos(prisma, { identificador: "999999" }, { hoy: "2026-06-03" });
    expect(res.cuenta).toBeNull();
    expect(res.vencimientos.length).toBeGreaterThan(0); // fallback: todos los pendientes
  });

  it("sin identificador en el payload: fallback a todos los pendientes", async () => {
    const { contrato } = await crearContratoBasico(prisma);
    await crearObligacionVariable(prisma, contrato.id);
    await materializarVencimientos(prisma, { hoy: "2026-06-03" });

    const res = await analizarCandidatos(prisma, {}, { hoy: "2026-06-03" });
    expect(res.cuenta).toBeNull();
    expect(res.vencimientos.length).toBeGreaterThan(0);
  });
});
