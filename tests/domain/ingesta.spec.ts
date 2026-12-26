// SPEC (integración): pipeline de ingesta de facturas por email.
// Reglas (plan auditado):
// - Idempotencia por messageId: el mismo email no se procesa dos veces.
// - Match por identificador NORMALIZADO contra CuentaServicio → vencimiento
//   FACTURA_PENDIENTE del período que abarca el MES de vencimiento de la factura
//   (nunca "el pendiente más viejo": un hueco correría todas las siguientes;
//   si ese período no existe o ya está facturado → REVISION) → registrarFactura (monto real + fecha real)
//   + PDF adjuntado como Archivo FACTURA → PROCESADO.
// - TODO lo dudoso va a REVISION con motivo y payload — nunca se pierde:
//   cuenta desconocida, sin PDF, ambigüedad (ABL dividido: 2 obligaciones
//   sobre la misma cuenta), sin vencimiento pendiente.
// - Aviso repetido (MetroGAS manda factura + "próximo vencimiento" con los mismos
//   datos): si la obligación ya tiene esa factura (mismo monto y fecha), el email
//   queda vinculado a ella y NO consume el período siguiente.
// - El PDF se guarda en storage SIEMPRE (también en REVISION, vía payload).
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { procesarEmail, type EmailEntrante } from "@/domain/ingesta";
import { materializarVencimientos } from "@/domain/materializacion";
import { createTestClient, truncateAll } from "../helpers/db";
import { crearContratoBasico } from "../helpers/fixtures";

const prisma = createTestClient();
let storageRaiz: string;

beforeAll(async () => {
  storageRaiz = await mkdtemp(path.join(tmpdir(), "deptos-ingesta-"));
});
beforeEach(() => truncateAll(prisma));
afterAll(async () => {
  await rm(storageRaiz, { recursive: true, force: true });
  await prisma.$disconnect();
});

const TEXTO_EDENOR = `EDENOR S.A.
N° de cliente: 30-1234567-8
Vencimiento: 25/06/2026
Total a pagar: $ 48.200,50`;

function emailEdenor(messageId = "msg-1"): EmailEntrante {
  return {
    messageId,
    remitente: "facturadigital@edenor.com.ar",
    asunto: "Tu factura de Edenor",
    fecha: new Date("2026-06-10T10:00:00Z"),
    adjuntos: [
      { nombre: "factura.pdf", mime: "application/pdf", data: Buffer.from("%PDF-fake-edenor") },
    ],
  };
}

// extractor de texto inyectado: en tests no parseamos PDF real
const extraerTexto = async () => TEXTO_EDENOR;

async function setupCuentaEdenor(periodicidad: "MENSUAL" | "BIMESTRAL" = "MENSUAL") {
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
      periodicidad,
      diaVencimiento: 20,
    },
  });
  await materializarVencimientos(prisma, { hoy: "2026-06-03" });
  return { cuenta, obligacion, contrato };
}

describe("procesarEmail — camino feliz", () => {
  it("matchea la cuenta, factura el período de la factura y adjunta el PDF", async () => {
    await setupCuentaEdenor();

    const res = await procesarEmail(prisma, emailEdenor(), { storageRaiz, extraerTexto });
    expect(res.estado).toBe("PROCESADO");

    const ingesta = await prisma.emailIngesta.findUniqueOrThrow({
      where: { messageId: "msg-1" },
      include: { vencimiento: true, archivo: true },
    });
    expect(ingesta.estado).toBe("PROCESADO");
    expect(ingesta.vencimiento!.periodoLabel).toBe("2026-06");
    expect(ingesta.vencimiento!.montoFacturado?.toString()).toBe("48200.5");
    expect(ingesta.vencimiento!.estadoFactura).toBe("FACTURADO");
    // la fecha real de la factura corrige la estimada (20/06 → 25/06)
    expect(ingesta.vencimiento!.fechaVencimiento.toISOString().slice(0, 10)).toBe("2026-06-25");
    expect(ingesta.archivo!.tipo).toBe("FACTURA");
    expect(ingesta.archivo!.vencimientoId).toBe(ingesta.vencimientoId);
  });

  it("es idempotente por messageId", async () => {
    await setupCuentaEdenor();
    await procesarEmail(prisma, emailEdenor(), { storageRaiz, extraerTexto });
    const res = await procesarEmail(prisma, emailEdenor(), { storageRaiz, extraerTexto });

    expect(res.estado).toBe("YA_PROCESADO");
    expect(await prisma.emailIngesta.count()).toBe(1);
    expect(await prisma.archivo.count()).toBe(1);
  });

  it("un aviso repetido de la misma factura no factura el período siguiente", async () => {
    const { obligacion } = await setupCuentaEdenor();
    await procesarEmail(prisma, emailEdenor("msg-factura"), { storageRaiz, extraerTexto });
    const res = await procesarEmail(prisma, emailEdenor("msg-aviso"), { storageRaiz, extraerTexto });

    expect(res.estado).toBe("YA_PROCESADO");
    const facturados = await prisma.vencimiento.findMany({
      where: { obligacionId: obligacion.id, estadoFactura: "FACTURADO" },
    });
    expect(facturados.map((v) => v.periodoLabel)).toEqual(["2026-06"]);
    // el aviso no se pierde: queda en el historial, vinculado a la misma factura
    const aviso = await prisma.emailIngesta.findUniqueOrThrow({ where: { messageId: "msg-aviso" } });
    expect(aviso.estado).toBe("PROCESADO");
    expect(aviso.vencimientoId).toBe(facturados[0].id);
    expect(aviso.motivo).toMatch(/repetido/i);
  });

  it("mismo monto con otra fecha de vencimiento es otra factura", async () => {
    const { obligacion } = await setupCuentaEdenor();
    await procesarEmail(prisma, emailEdenor("msg-junio"), { storageRaiz, extraerTexto });
    const res = await procesarEmail(prisma, emailEdenor("msg-julio"), {
      storageRaiz,
      extraerTexto: async () => TEXTO_EDENOR.replace("25/06/2026", "25/07/2026"),
    });

    expect(res.estado).toBe("PROCESADO");
    expect(
      await prisma.vencimiento.count({
        where: { obligacionId: obligacion.id, estadoFactura: "FACTURADO" },
      }),
    ).toBe(2);
  });

  it("el identificador matchea aunque difiera el formato (guiones/espacios)", async () => {
    const { inmueble } = await crearContratoBasico(prisma).then(async (r) => {
      await prisma.cuentaServicio.create({
        data: { inmuebleId: r.inmueble.id, proveedor: "EDENOR", identificador: "30 1234567 8" },
      });
      const o = await prisma.obligacionRecurrente.create({
        data: {
          contratoId: r.contrato.id,
          cuentaServicioId: (await prisma.cuentaServicio.findFirstOrThrow()).id,
          tipo: "EDENOR",
          pagadorOperativo: "INQUILINO",
          aCargoDe: "INQUILINO",
          montoTipo: "VARIABLE",
          moneda: "ARS",
          periodicidad: "MENSUAL",
          diaVencimiento: 20,
        },
      });
      void o;
      await materializarVencimientos(prisma, { hoy: "2026-06-03" });
      return r;
    });
    void inmueble;

    const res = await procesarEmail(prisma, emailEdenor(), { storageRaiz, extraerTexto });
    expect(res.estado).toBe("PROCESADO");
  });
});

describe("procesarEmail — a qué período va la factura", () => {
  const conFecha = (fecha: string) => async () => TEXTO_EDENOR.replace("25/06/2026", fecha);
  const facturados = async (obligacionId: string) =>
    (
      await prisma.vencimiento.findMany({
        where: { obligacionId, estadoFactura: "FACTURADO" },
        orderBy: { periodoDesde: "asc" },
      })
    ).map((v) => v.periodoLabel);

  it("un mes anterior sin cargar no corre la factura: va al mes de su vencimiento", async () => {
    const { obligacion } = await setupCuentaEdenor();
    const res = await procesarEmail(prisma, emailEdenor(), {
      storageRaiz,
      extraerTexto: conFecha("31/07/2026"),
    });
    expect(res.estado).toBe("PROCESADO");
    expect(await facturados(obligacion.id)).toEqual(["2026-07"]); // junio sigue pendiente
  });

  it("bimestral: el segundo mes pertenece al mismo período", async () => {
    const { obligacion } = await setupCuentaEdenor("BIMESTRAL");
    const res = await procesarEmail(prisma, emailEdenor(), {
      storageRaiz,
      extraerTexto: conFecha("12/07/2026"),
    });
    expect(res.estado).toBe("PROCESADO");
    expect(await facturados(obligacion.id)).toEqual(["2026-06/07"]);
  });

  it("período ya facturado con otros datos → REVISION, sin tocar el siguiente", async () => {
    const { obligacion } = await setupCuentaEdenor();
    await procesarEmail(prisma, emailEdenor("msg-a"), { storageRaiz, extraerTexto });
    const res = await procesarEmail(prisma, emailEdenor("msg-b"), {
      storageRaiz,
      extraerTexto: async () => TEXTO_EDENOR.replace("48.200,50", "51.000,00"),
    });
    expect(res.estado).toBe("REVISION");
    const b = await prisma.emailIngesta.findUniqueOrThrow({ where: { messageId: "msg-b" } });
    expect(b.motivo).toMatch(/2026-06.*ya/i);
    expect(await facturados(obligacion.id)).toEqual(["2026-06"]);
  });

  it("factura de un mes sin período generado → REVISION", async () => {
    const { obligacion } = await setupCuentaEdenor();
    const res = await procesarEmail(prisma, emailEdenor(), {
      storageRaiz,
      extraerTexto: conFecha("25/05/2026"),
    });
    expect(res.estado).toBe("REVISION");
    expect(await facturados(obligacion.id)).toEqual([]);
  });

  it("no factura un período anulado", async () => {
    const { obligacion } = await setupCuentaEdenor();
    await prisma.vencimiento.updateMany({
      where: { obligacionId: obligacion.id, periodoLabel: "2026-06" },
      data: { estadoPago: "ANULADO" },
    });
    const res = await procesarEmail(prisma, emailEdenor(), { storageRaiz, extraerTexto });
    expect(res.estado).toBe("REVISION");
  });
});

describe("procesarEmail — avisos sin importe (Edenor)", () => {
  // Edenor nunca manda el importe: el aviso ubica el período y corrige la fecha;
  // una persona solo completa el monto. El segundo aviso no duplica la revisión.
  const aviso = (messageId: string, cuerpo: string): EmailEntrante => ({
    messageId,
    remitente: "notificaciones@edenor.com",
    asunto: "Tu factura está disponible",
    fecha: new Date("2026-06-10T10:00:00Z"),
    adjuntos: [],
    cuerpo,
  });
  const conCuenta =
    "tu factura de la calle FALSA 123 | | | Ciudad Autonoma de Bs As, número de cuenta: 30-1234567-8, que vence el 28/06/2026.";
  const conDomicilio =
    "Te informamos que el 28/06/2026 vence tu factura del domicilio en FALSA 123 y se encuentra disponible";
  const ver = (messageId: string) => prisma.emailIngesta.findUniqueOrThrow({ where: { messageId } });
  const junio = () => prisma.vencimiento.findFirstOrThrow({ where: { periodoLabel: "2026-06" } });

  it.each([["cuenta", conCuenta], ["domicilio", conDomicilio]])(
    "reconocido por %s: REVISION con período sugerido y fecha corregida",
    async (_por, cuerpo) => {
      const { cuenta } = await setupCuentaEdenor();
      const res = await procesarEmail(prisma, aviso("a1", cuerpo), { storageRaiz });
      expect(res.estado).toBe("REVISION");
      const v = await junio();
      expect(v.fechaVencimiento.toISOString().slice(0, 10)).toBe("2026-06-28");
      expect(v.montoFacturado).toBeNull(); // nunca se inventa el importe
      const i = await ver("a1");
      expect(i.motivo).toMatch(/falta el importe/i);
      expect(i.payload).toMatchObject({ cuentaId: cuenta.id, vencimientoSugeridoId: v.id });
    },
  );

  it("el segundo aviso de la misma factura no agrega otra revisión", async () => {
    await setupCuentaEdenor();
    await procesarEmail(prisma, aviso("a1", conCuenta), { storageRaiz });
    const res = await procesarEmail(prisma, aviso("a2", conDomicilio), { storageRaiz });
    expect(res.estado).toBe("YA_PROCESADO");
    expect(await prisma.emailIngesta.count({ where: { estado: "REVISION" } })).toBe(1);
    expect((await ver("a2")).vencimientoId).toBe((await junio()).id);
  });

  it("otra factura que vence el mismo mes NO es repetida (caso real: 01/07 y 31/07)", async () => {
    await setupCuentaEdenor();
    await procesarEmail(prisma, aviso("a1", conCuenta.replace("28/06", "01/06")), { storageRaiz });
    const res = await procesarEmail(prisma, aviso("a2", conCuenta.replace("28/06", "30/06")), { storageRaiz });
    expect(res.estado).toBe("REVISION");
    const segunda = await ver("a2");
    expect(segunda.motivo).toMatch(/otra factura/i);
    expect(segunda.payload).not.toHaveProperty("vencimientoSugeridoId"); // decide una persona
    // la fecha de la primera no se pisa
    expect((await junio()).fechaVencimiento.toISOString().slice(0, 10)).toBe("2026-06-01");
  });

  it("si ya se cargó el importe, el aviso posterior se vincula a esa factura", async () => {
    await setupCuentaEdenor();
    const v = await junio();
    await prisma.vencimiento.update({
      where: { id: v.id },
      data: { estadoFactura: "FACTURADO", montoFacturado: "100.00", fechaVencimiento: new Date("2026-06-28") },
    });
    const res = await procesarEmail(prisma, aviso("a1", conDomicilio), { storageRaiz });
    expect(res.estado).toBe("YA_PROCESADO");
    expect((await ver("a1")).vencimientoId).toBe(v.id);
  });

  it("domicilio que coincide con dos inmuebles → no adivina", async () => {
    await setupCuentaEdenor();
    const otro = await prisma.inmueble.create({ data: { alias: "Otro", direccion: "Falsa 123" } });
    await prisma.cuentaServicio.create({
      data: { inmuebleId: otro.id, proveedor: "EDENOR", identificador: "999" },
    });
    await procesarEmail(prisma, aviso("a1", conDomicilio), { storageRaiz });
    expect((await ver("a1")).payload).not.toHaveProperty("cuentaId");
    expect((await junio()).fechaVencimiento.toISOString().slice(0, 10)).toBe("2026-06-20");
  });
});

describe("procesarEmail — varios PDF", () => {
  it("expensas: usa y adjunta el cupón, no el resumen del edificio", async () => {
    const { inmueble, contrato } = await crearContratoBasico(prisma);
    const cuenta = await prisma.cuentaServicio.create({
      data: { inmuebleId: inmueble.id, proveedor: "EXPENSAS", identificador: "123-045" },
    });
    await prisma.obligacionRecurrente.create({
      data: {
        contratoId: contrato.id, cuentaServicioId: cuenta.id, tipo: "EXPENSAS",
        pagadorOperativo: "INQUILINO", aCargoDe: "INQUILINO", montoTipo: "VARIABLE",
        moneda: "ARS", periodicidad: "MENSUAL", diaVencimiento: 10,
      },
    });
    await materializarVencimientos(prisma, { hoy: "2026-06-03" });
    const textos: Record<string, string> = {
      "%PDF-resumen": "EDENOR cuenta: 140.991 Vencimiento 10/06/2026",
      "%PDF-cupon":
        "UF: 045\nCUPON DE PAGO\nEDIFICIO 123 - AV. COLON 5320\nTotal 1º vto: 10/06/2026 $ 151.004,94",
    };
    const res = await procesarEmail(
      prisma,
      {
        messageId: "exp", remitente: "alguien@gmail.com", asunto: "Expensas", fecha: new Date("2026-06-05"),
        adjuntos: ["resumen", "cupon"].map((n) => ({
          nombre: `${n}.pdf`, mime: "application/pdf", data: Buffer.from(`%PDF-${n}`),
        })),
      },
      { storageRaiz, extraerTexto: async (b) => textos[b.toString()] },
    );
    expect(res.estado).toBe("PROCESADO");
    const i = await prisma.emailIngesta.findUniqueOrThrow({
      where: { messageId: "exp" }, include: { vencimiento: true, archivo: true },
    });
    expect(i.vencimiento!.montoFacturado?.toFixed(2)).toBe("151004.94");
    expect(i.archivo!.nombreOriginal).toBe("cupon.pdf");
  });
});

describe("procesarEmail — cola de revisión (nada se pierde)", () => {
  it("cuenta desconocida → REVISION con payload y PDF guardado", async () => {
    await crearContratoBasico(prisma); // sin cuenta Edenor

    const res = await procesarEmail(prisma, emailEdenor(), { storageRaiz, extraerTexto });
    expect(res.estado).toBe("REVISION");

    const ingesta = await prisma.emailIngesta.findUniqueOrThrow({ where: { messageId: "msg-1" } });
    expect(ingesta.motivo).toMatch(/cuenta/i);
    const payload = ingesta.payload as Record<string, unknown>;
    expect(payload.identificador).toBe("30-1234567-8");
    expect(payload.storagePath).toBeTruthy(); // el PDF quedó en storage
  });

  it("sin adjunto PDF → REVISION", async () => {
    await setupCuentaEdenor();
    const res = await procesarEmail(
      prisma,
      { ...emailEdenor(), adjuntos: [] },
      { storageRaiz, extraerTexto },
    );
    expect(res.estado).toBe("REVISION");
    const ingesta = await prisma.emailIngesta.findUniqueOrThrow({ where: { messageId: "msg-1" } });
    expect(ingesta.motivo).toMatch(/adjunto|pdf/i);
  });

  it("ABL dividido (2 obligaciones sobre la misma cuenta) → REVISION por ambigüedad", async () => {
    const { inmueble, contrato } = await crearContratoBasico(prisma);
    const cuenta = await prisma.cuentaServicio.create({
      data: { inmuebleId: inmueble.id, proveedor: "ABL_AGIP", identificador: "30-1234567-8" },
    });
    for (const [tipo, pagador] of [
      ["IMPUESTO_INMOBILIARIO", "PROPIETARIO"],
      ["ABL", "INQUILINO"],
    ] as const) {
      await prisma.obligacionRecurrente.create({
        data: {
          contratoId: contrato.id,
          cuentaServicioId: cuenta.id,
          tipo,
          pagadorOperativo: pagador,
          aCargoDe: pagador,
          montoTipo: "VARIABLE",
          moneda: "ARS",
          periodicidad: "BIMESTRAL",
          diaVencimiento: 12,
        },
      });
    }
    await materializarVencimientos(prisma, { hoy: "2026-06-03" });

    const res = await procesarEmail(prisma, emailEdenor(), { storageRaiz, extraerTexto });
    expect(res.estado).toBe("REVISION");
    const ingesta = await prisma.emailIngesta.findUniqueOrThrow({ where: { messageId: "msg-1" } });
    expect(ingesta.motivo).toMatch(/ambig/i);
  });

  it("sin vencimiento FACTURA_PENDIENTE → REVISION", async () => {
    const { obligacion } = await setupCuentaEdenor();
    await prisma.vencimiento.updateMany({
      where: { obligacionId: obligacion.id },
      data: { estadoFactura: "FACTURADO", facturaRecibida: true },
    });

    const res = await procesarEmail(prisma, emailEdenor(), { storageRaiz, extraerTexto });
    expect(res.estado).toBe("REVISION");
  });

  it("sin PDF pero el CUERPO trae datos completos y matchea → PROCESADO sin archivo", async () => {
    await setupCuentaEdenor();
    const res = await procesarEmail(
      prisma,
      {
        ...emailEdenor(),
        adjuntos: [],
        cuerpo: `EDENOR S.A.\nNúmero de cuenta: 30-1234567-8\nTotal a pagar: $ 48.200,50\nVencimiento: 25/06/2026`,
      },
      { storageRaiz, extraerTexto },
    );
    expect(res.estado).toBe("PROCESADO");

    const ingesta = await prisma.emailIngesta.findUniqueOrThrow({
      where: { messageId: "msg-1" },
      include: { vencimiento: true },
    });
    expect(ingesta.archivoId).toBeNull(); // no había PDF
    expect(ingesta.vencimiento!.montoFacturado?.toString()).toBe("48200.5");
  });

  it("sin PDF y cuerpo incompleto (aviso real de Edenor) → REVISION con identificador extraído", async () => {
    await setupCuentaEdenor();
    // Basado en un email real: aviso de vencimiento SIN monto ni fecha
    const res = await procesarEmail(
      prisma,
      {
        ...emailEdenor(),
        asunto: "Aviso de vencimiento de tu factura - Cuenta 30-1234567-8",
        adjuntos: [],
        cuerpo: `Cliente: Fulano Domicilio: Calle 123 Número de cuenta: 30-1234567-8
Tu última factura de edenor se encuentra vencida. Ingresá a edenordigital.com`,
      },
      { storageRaiz, extraerTexto },
    );
    expect(res.estado).toBe("REVISION");

    const ingesta = await prisma.emailIngesta.findUniqueOrThrow({ where: { messageId: "msg-1" } });
    const payload = ingesta.payload as Record<string, unknown>;
    expect(payload.identificador).toBe("30-1234567-8"); // extraído del cuerpo
    expect(payload.proveedor).toBe("EDENOR");
  });

  it("texto sin datos extraíbles → REVISION", async () => {
    await setupCuentaEdenor();
    const res = await procesarEmail(prisma, emailEdenor(), {
      storageRaiz,
      extraerTexto: async () => "contenido ilegible",
    });
    expect(res.estado).toBe("REVISION");
  });

  it("PDF ilegible (extraerTexto tira) → REVISION con el PDF guardado, sin propagar el error", async () => {
    await setupCuentaEdenor();
    // pdf-parse puede tirar con PDFs escaneados/cifrados/corruptos: NO es fatal,
    // el PDF ya se guardó y el email debe quedar visible en revisión, no reintentarse infinito.
    const res = await procesarEmail(prisma, emailEdenor(), {
      storageRaiz,
      extraerTexto: async () => {
        throw new Error("pdf ilegible");
      },
    });
    expect(res.estado).toBe("REVISION");

    const ingesta = await prisma.emailIngesta.findUniqueOrThrow({ where: { messageId: "msg-1" } });
    expect(ingesta.motivo).toMatch(/pdf/i);
    const payload = ingesta.payload as Record<string, unknown>;
    expect(payload.storagePath).toBeTruthy(); // el PDF quedó en storage para el humano
  });
});
