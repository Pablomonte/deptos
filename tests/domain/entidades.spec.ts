// SPEC (integración): edición y borrado SEGURO de entidades.
// Reglas (plan aprobado):
// - Editar campos básicos actualiza datos sin tocar históricos.
// - "Eliminar" con historial = DESACTIVAR (soft); el borrado físico solo
//   procede si la entidad no tiene relaciones; si tiene → error que sugiere
//   desactivar. Nunca se pierde información contable.
// - Editar una obligación afecta SOLO materializaciones futuras: los
//   vencimientos ya creados conservan sus snapshots.
// - Finalizar contrato: VIGENTE → FINALIZADO + desactiva sus obligaciones.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  actualizarContrato,
  actualizarObligacion,
  eliminarCuentaServicio,
  eliminarInmueble,
  eliminarInquilino,
  eliminarObligacion,
  finalizarContrato,
} from "@/domain/entidades";
import { registrarFactura } from "@/domain/facturas";
import { materializarVencimientos } from "@/domain/materializacion";
import { createTestClient, truncateAll } from "../helpers/db";
import { crearContratoBasico, crearObligacionAlquiler, crearObligacionVariable } from "../helpers/fixtures";

const prisma = createTestClient();

beforeEach(() => truncateAll(prisma));
afterAll(() => prisma.$disconnect());

describe("eliminarInmueble", () => {
  it("sin relaciones: borrado físico procede", async () => {
    const inmueble = await prisma.inmueble.create({
      data: { alias: "Solo", direccion: "X 1" },
    });
    await eliminarInmueble(prisma, { inmuebleId: inmueble.id });
    expect(await prisma.inmueble.findUnique({ where: { id: inmueble.id } })).toBeNull();
  });

  it("con contratos: error que sugiere desactivar; nada se borra", async () => {
    const { inmueble } = await crearContratoBasico(prisma);
    await expect(eliminarInmueble(prisma, { inmuebleId: inmueble.id })).rejects.toThrow(/desactiv/i);
    expect(await prisma.inmueble.findUnique({ where: { id: inmueble.id } })).not.toBeNull();
  });

  it("con cuentas de servicio: también rechaza", async () => {
    const inmueble = await prisma.inmueble.create({ data: { alias: "ConCuenta", direccion: "X 2" } });
    await prisma.cuentaServicio.create({
      data: { inmuebleId: inmueble.id, proveedor: "EDENOR", identificador: "1" },
    });
    await expect(eliminarInmueble(prisma, { inmuebleId: inmueble.id })).rejects.toThrow(/desactiv/i);
  });
});

describe("eliminarCuentaServicio", () => {
  it("sin obligaciones: procede; con obligaciones: rechaza", async () => {
    const { inmueble, contrato } = await crearContratoBasico(prisma);
    const libre = await prisma.cuentaServicio.create({
      data: { inmuebleId: inmueble.id, proveedor: "INTERNET", identificador: "libre-1" },
    });
    const usada = await prisma.cuentaServicio.create({
      data: { inmuebleId: inmueble.id, proveedor: "EDENOR", identificador: "usada-1" },
    });
    await prisma.obligacionRecurrente.create({
      data: {
        contratoId: contrato.id,
        cuentaServicioId: usada.id,
        tipo: "EDENOR",
        pagadorOperativo: "INQUILINO",
        aCargoDe: "INQUILINO",
        montoTipo: "VARIABLE",
        moneda: "ARS",
        periodicidad: "MENSUAL",
      },
    });

    await eliminarCuentaServicio(prisma, { cuentaId: libre.id });
    expect(await prisma.cuentaServicio.findUnique({ where: { id: libre.id } })).toBeNull();

    await expect(eliminarCuentaServicio(prisma, { cuentaId: usada.id })).rejects.toThrow(/desactiv/i);
  });
});

describe("eliminarInquilino", () => {
  it("con contratos rechaza; sin contratos procede", async () => {
    const libre = await prisma.inquilino.create({ data: { nombre: "Libre" } });
    await eliminarInquilino(prisma, { inquilinoId: libre.id });
    expect(await prisma.inquilino.findUnique({ where: { id: libre.id } })).toBeNull();

    const { contrato } = await crearContratoBasico(prisma);
    const conContrato = await prisma.inquilino.create({ data: { nombre: "Atado" } });
    await prisma.contratoInquilino.create({
      data: { contratoId: contrato.id, inquilinoId: conContrato.id, rol: "TITULAR" },
    });
    await expect(eliminarInquilino(prisma, { inquilinoId: conContrato.id })).rejects.toThrow(/contrato/i);
  });
});

describe("eliminarObligacion", () => {
  it("sin historial: borra la obligación y sus vencimientos vacíos", async () => {
    const { contrato } = await crearContratoBasico(prisma);
    const obligacion = await crearObligacionVariable(prisma, contrato.id);
    await materializarVencimientos(prisma, { hoy: "2026-06-03" });
    expect(await prisma.vencimiento.count({ where: { obligacionId: obligacion.id } })).toBeGreaterThan(0);

    await eliminarObligacion(prisma, { obligacionId: obligacion.id });

    expect(await prisma.obligacionRecurrente.findUnique({ where: { id: obligacion.id } })).toBeNull();
    expect(await prisma.vencimiento.count({ where: { obligacionId: obligacion.id } })).toBe(0);
  });

  it("con factura recibida: rechaza sugiriendo desactivar; no borra nada", async () => {
    const { contrato } = await crearContratoBasico(prisma);
    const obligacion = await crearObligacionVariable(prisma, contrato.id);
    await materializarVencimientos(prisma, { hoy: "2026-06-03" });
    const v = await prisma.vencimiento.findFirstOrThrow({ where: { obligacionId: obligacion.id } });
    await registrarFactura(prisma, { vencimientoId: v.id, montoFacturado: "12345.00" });

    await expect(eliminarObligacion(prisma, { obligacionId: obligacion.id })).rejects.toThrow(/desactiv/i);
    expect(await prisma.obligacionRecurrente.findUnique({ where: { id: obligacion.id } })).not.toBeNull();
    expect(await prisma.vencimiento.count({ where: { obligacionId: obligacion.id } })).toBeGreaterThan(0);
  });
});

describe("actualizarObligacion — solo afecta el futuro", () => {
  it("los vencimientos ya materializados conservan sus snapshots", async () => {
    const { contrato } = await crearContratoBasico(prisma);
    const obligacion = await crearObligacionVariable(prisma, contrato.id, {
      requiereComprobante: true,
    });
    await materializarVencimientos(prisma, { hoy: "2026-06-03" });
    const existentes = await prisma.vencimiento.findMany({ where: { obligacionId: obligacion.id } });

    await actualizarObligacion(prisma, {
      obligacionId: obligacion.id,
      datos: { diaVencimiento: 5, requiereComprobante: false, montoEstimado: "99999.00" },
    });

    // los ya creados no cambian (snapshot del día 20 y requiereComprobante=true)
    for (const v of existentes) {
      const actual = await prisma.vencimiento.findUniqueOrThrow({ where: { id: v.id } });
      expect(actual.fechaVencimiento).toEqual(v.fechaVencimiento);
      expect(actual.requiereComprobante).toBe(true);
    }

    // una materialización posterior usa la config nueva (día 5)
    await materializarVencimientos(prisma, { hoy: "2026-09-15" });
    const nuevo = await prisma.vencimiento.findFirstOrThrow({
      where: { obligacionId: obligacion.id, periodoLabel: "2026-12" },
    });
    expect(nuevo.fechaVencimiento.toISOString().slice(0, 10)).toBe("2026-12-05");
    expect(nuevo.requiereComprobante).toBe(false);
  });
});

describe("actualizarContrato — datos básicos", () => {
  it("edita monto inicial, moneda, destino y fechas; persiste", async () => {
    const { contrato } = await crearContratoBasico(prisma);

    await actualizarContrato(prisma, {
      contratoId: contrato.id,
      datos: {
        montoAlquilerInicial: "382000.00",
        monedaAlquiler: "USD",
        destino: "COMERCIAL",
        fechaInicio: new Date("2025-11-01"),
        fechaFin: new Date("2027-11-01"),
        diaVencimientoAlquiler: 5,
        indicePactado: "IPC",
        periodicidadAjusteMeses: 3,
      },
    });

    const c = await prisma.contrato.findUniqueOrThrow({ where: { id: contrato.id } });
    expect(c.montoAlquilerInicial.toString()).toBe("382000");
    expect(c.monedaAlquiler).toBe("USD");
    expect(c.destino).toBe("COMERCIAL");
    expect(c.fechaInicio.toISOString().slice(0, 10)).toBe("2025-11-01");
    expect(c.fechaFin.toISOString().slice(0, 10)).toBe("2027-11-01");
    expect(c.diaVencimientoAlquiler).toBe(5);
    expect(c.indicePactado).toBe("IPC");
  });

  it("con índice pactado, fechaBaseAjuste sigue al nuevo inicio", async () => {
    const { contrato } = await crearContratoBasico(prisma); // ICL, base 2026-04-01

    await actualizarContrato(prisma, {
      contratoId: contrato.id,
      datos: { fechaInicio: new Date("2025-11-01"), indicePactado: "IPC" },
    });

    const c = await prisma.contrato.findUniqueOrThrow({ where: { id: contrato.id } });
    expect(c.fechaBaseAjuste?.toISOString().slice(0, 10)).toBe("2025-11-01");
  });

  it("indicePactado=NINGUNO anula fechaBaseAjuste", async () => {
    const { contrato } = await crearContratoBasico(prisma);

    await actualizarContrato(prisma, {
      contratoId: contrato.id,
      datos: { indicePactado: "NINGUNO", periodicidadAjusteMeses: null },
    });

    const c = await prisma.contrato.findUniqueOrThrow({ where: { id: contrato.id } });
    expect(c.fechaBaseAjuste).toBeNull();
  });

  it("no reescribe los vencimientos ya materializados", async () => {
    const { contrato } = await crearContratoBasico(prisma); // 650000.00
    const obligacion = await crearObligacionAlquiler(prisma, contrato.id);
    await materializarVencimientos(prisma, { hoy: "2026-06-03" });
    const antes = await prisma.vencimiento.findMany({ where: { obligacionId: obligacion.id } });
    expect(antes.length).toBeGreaterThan(0);

    await actualizarContrato(prisma, {
      contratoId: contrato.id,
      datos: { montoAlquilerInicial: "382000.00" },
    });

    for (const v of antes) {
      const actual = await prisma.vencimiento.findUniqueOrThrow({ where: { id: v.id } });
      expect(actual.montoEsperado?.toString()).toBe(v.montoEsperado?.toString());
    }
  });
});

describe("finalizarContrato", () => {
  it("VIGENTE → FINALIZADO y desactiva sus obligaciones", async () => {
    const { contrato } = await crearContratoBasico(prisma);
    await crearObligacionAlquiler(prisma, contrato.id);

    await finalizarContrato(prisma, { contratoId: contrato.id });

    expect((await prisma.contrato.findUniqueOrThrow({ where: { id: contrato.id } })).estado).toBe("FINALIZADO");
    const obligaciones = await prisma.obligacionRecurrente.findMany({ where: { contratoId: contrato.id } });
    expect(obligaciones.every((o) => !o.activa)).toBe(true);

    // un contrato finalizado ya no materializa
    const res = await materializarVencimientos(prisma, { hoy: "2026-06-03" });
    expect(res.creados).toBe(0);
  });
});
