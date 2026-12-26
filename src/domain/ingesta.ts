// Pipeline de ingesta de facturas por email (casilla dedicada).
// Idempotente por messageId. TODO lo dudoso → cola de REVISION, nunca se pierde.
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { guardarArchivo } from "@/lib/storage";
import {
  coincideDomicilio,
  elegirLectura,
  extraerDatosFactura,
  lecturaCompleta,
  normalizarIdentificador,
  type DatosExtraidos,
} from "./extractores";
import { registrarFactura } from "./facturas";
import { toDate, toIso } from "./fechas";
import { periodoAbarcaMes, type Periodicidad } from "./periodos";

export interface AdjuntoEmail {
  nombre: string;
  mime: string;
  data: Buffer;
}

export interface EmailEntrante {
  messageId: string;
  remitente: string;
  asunto: string;
  fecha: Date;
  adjuntos: AdjuntoEmail[];
  /** Cuerpo en texto plano: fuente de extracción cuando no hay PDF
   *  (Edenor/Metrogas suelen mandar los datos en el cuerpo o solo un link). */
  cuerpo?: string;
}

export interface OpcionesIngesta {
  storageRaiz: string;
  /** Inyectable para tests; default: pdf-parse. */
  extraerTexto?: (pdf: Buffer) => Promise<string>;
}

export interface ResultadoIngesta {
  estado: "PROCESADO" | "REVISION" | "YA_PROCESADO";
}

async function pdfATexto(data: Buffer): Promise<string> {
  const { PDFParse } = await import("pdf-parse");
  const parser = new PDFParse({ data: new Uint8Array(data) });
  try {
    const res = await parser.getText();
    return res.text;
  } finally {
    await parser.destroy();
  }
}

/** Por número de cuenta; si el aviso no lo trae, por domicilio (solo si es inequívoco). */
async function buscarCuenta(prisma: PrismaClient, datos: DatosExtraidos) {
  const cuentas = await prisma.cuentaServicio.findMany({
    where: { activo: true },
    include: { inmueble: true },
  });
  if (datos.identificador) {
    const objetivo = normalizarIdentificador(datos.identificador);
    return cuentas.find((c) => normalizarIdentificador(c.identificador) === objetivo) ?? null;
  }
  const { domicilio, proveedor } = datos;
  if (!domicilio || !proveedor) return null;
  const posibles = cuentas.filter(
    (c) => c.proveedor === proveedor && coincideDomicilio(c.inmueble.direccion, domicilio),
  );
  return posibles.length === 1 ? posibles[0] : null;
}

const obligacionesActivas = (prisma: PrismaClient, cuentaServicioId: string) =>
  prisma.obligacionRecurrente.findMany({ where: { cuentaServicioId, activa: true } });

/** Vencimientos no anulados cuyo período abarca el mes de `fecha`. */
async function vencimientosDelMes(
  prisma: PrismaClient,
  obligacion: { id: string; periodicidad: Periodicidad },
  fecha: string,
) {
  const todos = await prisma.vencimiento.findMany({
    where: { obligacionId: obligacion.id, estadoPago: { not: "ANULADO" } },
  });
  return todos.filter((v) => periodoAbarcaMes(toIso(v.periodoDesde), obligacion.periodicidad, fecha));
}

export async function procesarEmail(
  prisma: PrismaClient,
  email: EmailEntrante,
  opts: OpcionesIngesta,
): Promise<ResultadoIngesta> {
  // Idempotencia
  const existente = await prisma.emailIngesta.findUnique({ where: { messageId: email.messageId } });
  if (existente) return { estado: "YA_PROCESADO" };

  const aRevision = async (motivo: string, payload: Prisma.InputJsonValue = {}) => {
    await prisma.emailIngesta.create({
      data: {
        messageId: email.messageId,
        remitente: email.remitente,
        asunto: email.asunto,
        fecha: email.fecha,
        estado: "REVISION",
        motivo,
        payload,
      },
    });
    return { estado: "REVISION" as const };
  };

  // Fuentes de extracción: cada PDF y, además, el cuerpo + asunto del email
  // (caso real: Edenor/Metrogas mandan los datos sin adjunto).
  const pdfs = email.adjuntos.filter(
    (a) => a.mime === "application/pdf" || /\.pdf$/i.test(a.nombre),
  );
  const fuentes: { datos: DatosExtraidos; pdf: AdjuntoEmail | null }[] = [];
  let pdfIlegible: string | null = null;
  for (const adjunto of pdfs) {
    try {
      const texto = await (opts.extraerTexto ?? pdfATexto)(adjunto.data);
      fuentes.push({ datos: extraerDatosFactura(texto, email.remitente), pdf: adjunto });
    } catch (e) {
      // pdf-parse puede fallar con PDFs escaneados/cifrados/corruptos. NO es fatal:
      // si ninguna otra fuente alcanza va a REVISION con el motivo, en vez de
      // propagar el error y reintentarse en silencio para siempre.
      pdfIlegible = e instanceof Error ? e.message : String(e);
    }
  }
  const cuerpo = [email.cuerpo ?? "", email.asunto].join("\n");
  fuentes.push({ datos: extraerDatosFactura(cuerpo, email.remitente), pdf: null });

  const elegida = fuentes[elegirLectura(fuentes.map((f) => f.datos))];
  const { datos } = elegida;
  if (lecturaCompleta(datos)) pdfIlegible = null;

  // El PDF se guarda SIEMPRE que haya uno: aun en revisión el humano necesita verlo.
  const pdf = elegida.pdf ?? pdfs.at(0);
  const guardado = pdf
    ? await guardarArchivo({
        data: pdf.data,
        nombreOriginal: pdf.nombre,
        mime: "application/pdf",
        raiz: opts.storageRaiz,
      })
    : null;

  const payload: Prisma.InputJsonObject = {
    ...datos,
    ...(guardado ? { nombreOriginal: pdf!.nombre, mime: "application/pdf", ...guardado } : {}),
    ...(pdfIlegible ? { pdfIlegible } : {}),
  };

  if (pdfIlegible) {
    return aRevision(`No se pudo leer el PDF: ${pdfIlegible}`, payload);
  }

  const vincular = async (vencimientoId: string, motivo: string) => {
    await prisma.emailIngesta.create({
      data: {
        messageId: email.messageId,
        remitente: email.remitente,
        asunto: email.asunto,
        fecha: email.fecha,
        estado: "PROCESADO",
        motivo,
        payload,
        vencimientoId,
      },
    });
    return { estado: "YA_PROCESADO" as const };
  };

  const cuenta = await buscarCuenta(prisma, datos);

  if (!datos.identificador || !datos.monto || !datos.fechaVencimiento) {
    if (cuenta) {
      const conCuenta = { ...payload, cuentaId: cuenta.id };
      if (datos.monto) {
        return aRevision("Aviso de pago: trae el importe, elegí a qué período corresponde", conCuenta);
      }
      // Aviso sin importe (Edenor nunca lo manda): se ubica el período y se
      // corrige la fecha; una persona solo completa el monto.
      const [obligacion, ...otras] = await obligacionesActivas(prisma, cuenta.id);
      if (datos.fechaVencimiento && obligacion && otras.length === 0) {
        const fecha = toDate(datos.fechaVencimiento);
        const delPeriodo = await vencimientosDelMes(prisma, obligacion, datos.fechaVencimiento);
        const facturado = delPeriodo.find(
          (v) => v.estadoFactura === "FACTURADO" && v.fechaVencimiento.getTime() === fecha.getTime(),
        );
        if (facturado) return vincular(facturado.id, "Aviso repetido de una factura ya registrada");

        const pendiente = delPeriodo.find((v) => v.estadoFactura === "FACTURA_PENDIENTE");
        if (pendiente) {
          const enCola = await prisma.emailIngesta.findFirst({
            where: {
              estado: "REVISION",
              payload: { path: ["vencimientoSugeridoId"], equals: pendiente.id },
            },
          });
          if (enCola) {
            // Edenor puede tener dos facturas que vencen el mismo mes (01/07 y 31/07)
            const { fechaVencimiento } = enCola.payload as Prisma.JsonObject;
            if (fechaVencimiento !== datos.fechaVencimiento) {
              return aRevision(
                `Otra factura del período ${pendiente.periodoLabel} ya está en revisión: elegí a qué período va`,
                conCuenta,
              );
            }
            return vincular(pendiente.id, "Aviso repetido: la factura ya está en revisión, falta el importe");
          }
          await prisma.vencimiento.update({
            where: { id: pendiente.id },
            data: { fechaVencimiento: fecha },
          });
          return aRevision("Falta el importe: el aviso no lo trae", {
            ...conCuenta,
            vencimientoSugeridoId: pendiente.id,
          });
        }
      }
      return aRevision(
        "Datos incompletos: la cuenta se reconoció, pero no hay un período pendiente para esa fecha",
        conCuenta,
      );
    }
    return aRevision(
      pdf
        ? "Datos incompletos (identificador/monto/vencimiento)"
        : "Sin PDF adjunto y datos incompletos en el cuerpo",
      payload,
    );
  }

  if (!cuenta) return aRevision(`Cuenta desconocida: ${datos.identificador}`, payload);

  const obligaciones = await obligacionesActivas(prisma, cuenta.id);
  if (obligaciones.length === 0) return aRevision("La cuenta no tiene obligaciones activas", payload);
  if (obligaciones.length > 1) {
    // ABL dividido y similares: una factura, varias obligaciones → decide un humano
    return aRevision(`Ambiguo: ${obligaciones.length} obligaciones sobre la cuenta`, payload);
  }

  // Aviso repetido: algunos proveedores (MetroGAS) mandan varios emails por la
  // misma factura. Si ya está registrada, se vincula sin consumir otro período.
  const yaFacturado = await prisma.vencimiento.findFirst({
    where: {
      obligacionId: obligaciones[0].id,
      estadoFactura: "FACTURADO",
      montoFacturado: datos.monto,
      fechaVencimiento: toDate(datos.fechaVencimiento),
    },
  });
  if (yaFacturado) {
    return vincular(yaFacturado.id, "Aviso repetido de una factura ya registrada");
  }

  // El período sale de la fecha de la factura, no del pendiente más viejo: con un
  // mes sin cargar, ese criterio corría todas las facturas siguientes.
  const { fechaVencimiento } = datos;
  const delPeriodo = await vencimientosDelMes(prisma, obligaciones[0], fechaVencimiento);
  const vencimiento = delPeriodo.find((v) => v.estadoFactura === "FACTURA_PENDIENTE");
  if (!vencimiento) {
    return aRevision(
      delPeriodo.length > 0
        ? `El período ${delPeriodo[0].periodoLabel} ya tiene una factura con otros datos`
        : `Sin período pendiente para una factura que vence el ${fechaVencimiento}`,
      payload,
    );
  }

  let archivoId: string | undefined;
  if (pdf && guardado) {
    const archivo = await prisma.archivo.create({
      data: {
        tipo: "FACTURA",
        vencimientoId: vencimiento.id,
        nombreOriginal: pdf.nombre,
        mime: "application/pdf",
        ...guardado,
      },
    });
    archivoId = archivo.id;
  }
  await registrarFactura(prisma, {
    vencimientoId: vencimiento.id,
    montoFacturado: datos.monto,
    fechaVencimiento: datos.fechaVencimiento,
  });

  await prisma.emailIngesta.create({
    data: {
      messageId: email.messageId,
      remitente: email.remitente,
      asunto: email.asunto,
      fecha: email.fecha,
      estado: "PROCESADO",
      payload,
      vencimientoId: vencimiento.id,
      archivoId,
    },
  });

  return { estado: "PROCESADO" };
}
