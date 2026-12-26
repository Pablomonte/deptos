"use server";
// Server Actions: validación zod en el borde, lógica en src/domain (testeada).
// Errores ESPERADOS (zod, reglas de dominio) se retornan como { error } para
// useActionState (patrón Next 16); nunca se tiran al usuario como 500.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { aplicarAjuste, crearAjusteManual, eliminarAjuste, proponerAjustes } from "@/domain/ajustes-flujo";
import { registrarFactura } from "@/domain/facturas";
import { sincronizarIndices } from "@/domain/indices";
import { crearVencimientoDePeriodo, materializarVencimientos } from "@/domain/materializacion";
import {
  actualizarContrato,
  actualizarCuentaServicio,
  actualizarInmueble,
  actualizarInquilino,
  actualizarObligacion,
  desactivarCuentaServicio,
  desactivarInmueble,
  eliminarCuentaServicio,
  eliminarInmueble,
  eliminarInquilino,
  eliminarObligacion,
  finalizarContrato,
} from "@/domain/entidades";
import { descartarIngestas, eliminarIngesta, recuperarIngesta } from "@/domain/ingesta-admin";
import { correrJob } from "@/domain/jobs";
import { revisarCasilla } from "@/lib/casilla";
import { registrarPago } from "@/domain/pagos";
import { anularVencimiento, desactivarObligacion, eliminarPago } from "@/domain/recuperacion";
import { revisarComprobante } from "@/domain/comprobantes";
import { prisma } from "@/lib/db";
import { fuenteRealIndices } from "@/lib/fuentes-indices";
import { hoyISO } from "@/lib/hoy";
import type { EstadoAccion } from "./form-con-error";

function mensajeDe(error: unknown): string {
  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    return `${issue?.path?.join(".") ?? "dato"}: ${issue?.message ?? "inválido"}`;
  }
  return error instanceof Error ? error.message : "Error inesperado";
}

/** Envuelve una mutación: errores esperados → { error } visible en el form. */
function conEstado(fn: (formData: FormData) => Promise<void>) {
  return async (_prev: EstadoAccion, formData: FormData): Promise<EstadoAccion> => {
    try {
      await fn(formData);
      return { error: null };
    } catch (error) {
      return { error: mensajeDe(error) };
    }
  };
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha YYYY-MM-DD");
const monto = z
  .string()
  .trim()
  .transform((s) => {
    if (s.includes(",")) {
      // Formato argentino: punto = miles, coma = decimal  →  1.500,50 → 1500.50
      return s.replace(/\./g, "").replace(",", ".");
    }
    // Solo puntos: punto seguido de exactamente 3 dígitos = separador de miles
    // 150.000 → 150000 / 150.50 → 150.50 (2 dígitos = decimal)
    return s.replace(/\.(\d{3})(?=\.|$)/g, "$1");
  })
  .pipe(z.string().regex(/^\d+(\.\d{1,2})?$/, "Monto inválido"));
const opcional = (v: FormDataEntryValue | null) => {
  const s = typeof v === "string" ? v.trim() : "";
  return s === "" ? undefined : s;
};

function refrescar() {
  for (const p of ["/", "/vencimientos", "/contratos", "/inmuebles", "/inquilinos", "/reportes"]) {
    revalidatePath(p);
  }
}

// --- Operativa ---

export async function materializarAction() {
  await materializarVencimientos(prisma, { hoy: hoyISO() });
  refrescar();
}

export async function sincronizarIndicesAction() {
  const hoy = hoyISO();
  await sincronizarIndices(prisma, fuenteRealIndices, { hoy });
  await proponerAjustes(prisma, { hoy });
  refrescar();
}

export async function aplicarAjusteAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(async (fd) => {
    const ajusteId = z.string().min(1).parse(fd.get("ajusteId"));
    await aplicarAjuste(prisma, { ajusteId });
    refrescar();
  })(prev, formData);
}

export async function eliminarAjusteAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(async (fd) => {
    const ajusteId = z.string().min(1).parse(fd.get("ajusteId"));
    await eliminarAjuste(prisma, { ajusteId });
    refrescar();
  })(prev, formData);
}

export async function crearAjusteManualAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(crearAjusteManualImpl)(prev, formData);
}

async function crearAjusteManualImpl(formData: FormData) {
  const datos = z
    .object({
      contratoId: z.string().min(1),
      fechaEfectiva: isoDate,
      montoNuevo: monto,
      notas: z.string().optional(),
    })
    .parse({
      contratoId: formData.get("contratoId"),
      fechaEfectiva: formData.get("fechaEfectiva"),
      montoNuevo: formData.get("montoNuevo"),
      notas: opcional(formData.get("notas")),
    });
  await crearAjusteManual(prisma, datos);
  refrescar();
}

export async function registrarPagoAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(registrarPagoImpl)(prev, formData);
}

async function registrarPagoImpl(formData: FormData) {
  const datos = z
    .object({
      vencimientoId: z.string().min(1),
      monto,
      fecha: isoDate,
      medio: z.enum(["TRANSFERENCIA", "EFECTIVO", "MERCADO_PAGO", "DEBITO_AUTOMATICO", "OTRO"]),
      pagadoPor: z.enum(["PROPIETARIO", "INQUILINO"]),
      moneda: z.enum(["ARS", "USD"]),
    })
    .parse({
      vencimientoId: formData.get("vencimientoId"),
      monto: formData.get("monto"),
      fecha: formData.get("fecha"),
      medio: formData.get("medio"),
      pagadoPor: formData.get("pagadoPor"),
      moneda: formData.get("moneda"),
    });

  await registrarPago(prisma, {
    fecha: datos.fecha,
    moneda: datos.moneda,
    montoTotal: datos.monto,
    medio: datos.medio,
    pagadoPor: datos.pagadoPor,
    aplicaciones: [{ vencimientoId: datos.vencimientoId, monto: datos.monto }],
  });
  refrescar();
}

export async function registrarFacturaAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(registrarFacturaImpl)(prev, formData);
}

async function registrarFacturaImpl(formData: FormData) {
  const datos = z
    .object({
      vencimientoId: z.string().min(1),
      monto,
      fechaVencimiento: isoDate.optional(),
    })
    .parse({
      vencimientoId: formData.get("vencimientoId"),
      monto: formData.get("monto"),
      fechaVencimiento: opcional(formData.get("fechaVencimiento")),
    });

  await registrarFactura(prisma, {
    vencimientoId: datos.vencimientoId,
    montoFacturado: datos.monto,
    fechaVencimiento: datos.fechaVencimiento,
  });
  refrescar();
}

export async function revisarComprobanteAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(revisarComprobanteImpl)(prev, formData);
}

async function revisarComprobanteImpl(formData: FormData) {
  const datos = z
    .object({
      vencimientoId: z.string().min(1),
      resultado: z.enum(["VERIFICADO", "RECHAZADO"]),
    })
    .parse({
      vencimientoId: formData.get("vencimientoId"),
      resultado: formData.get("resultado"),
    });
  await revisarComprobante(prisma, datos);
  refrescar();
}

// --- Ingesta: cola de revisión ---

/**
 * Dispara a demanda la misma rutina del worker (revisar casilla IMAP). Reusa el
 * job "revisar_casilla": el advisory lock evita pisarse con el cron y queda en JobRun.
 */
export async function revisarCasillaAction(): Promise<EstadoAccion> {
  try {
    const storageRaiz = process.env.STORAGE_DIR ?? "./storage";
    const res = await correrJob(prisma, "revisar_casilla", () =>
      revisarCasilla(prisma, { storageRaiz }),
    );
    if (!res.ejecutado) {
      return { error: null, mensaje: "Ya hay una revisión en curso (otra corrida tiene el lock)." };
    }
    const r = res.resultado!;
    if (!r.configurada) {
      return { error: "La casilla IMAP no está configurada (faltan IMAP_USER/IMAP_PASS)." };
    }
    refrescar();
    revalidatePath("/ingesta");
    return {
      error: null,
      mensaje: `Casilla revisada: ${r.procesados} procesado(s), ${r.revision} en revisión, ${r.errores} error(es).`,
    };
  } catch (error) {
    return { error: mensajeDe(error) };
  }
}

export async function resolverIngestaAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(resolverIngestaImpl)(prev, formData);
}

async function resolverIngestaImpl(formData: FormData) {
  const datos = z
    .object({
      ingestaId: z.string().min(1),
      // destino: id de un vencimiento existente, o "periodo:<obligacionId>:<YYYY-MM-DD>"
      // para crear el vencimiento de un período pasado (factura vencida).
      destino: z.string().min(1),
      monto,
      fechaVencimiento: isoDate.optional(),
    })
    .parse({
      ingestaId: formData.get("ingestaId"),
      destino: formData.get("destino"),
      monto: formData.get("monto"),
      fechaVencimiento: opcional(formData.get("fechaVencimiento")),
    });

  const ingesta = await prisma.emailIngesta.findUniqueOrThrow({ where: { id: datos.ingestaId } });
  if (ingesta.estado !== "REVISION") throw new Error("La ingesta no está en revisión");

  // Resolver el vencimiento destino: existente, o crear el del período pasado.
  let vencimientoId: string;
  if (datos.destino.startsWith("periodo:")) {
    const [, obligacionId, periodoDesde] = datos.destino.split(":");
    if (!obligacionId || !periodoDesde) throw new Error("Período inválido");
    const v = await crearVencimientoDePeriodo(prisma, { obligacionId, periodoDesde });
    vencimientoId = v.id;
  } else {
    vencimientoId = datos.destino;
  }

  const payload = (ingesta.payload ?? {}) as Record<string, unknown>;
  let archivoId: string | undefined;
  if (typeof payload.storagePath === "string") {
    const archivo = await prisma.archivo.create({
      data: {
        tipo: "FACTURA",
        vencimientoId,
        nombreOriginal: String(payload.nombreOriginal ?? "factura.pdf"),
        mime: String(payload.mime ?? "application/pdf"),
        tamanoBytes: Number(payload.tamanoBytes ?? 0),
        checksum: String(payload.checksum ?? ""),
        storagePath: payload.storagePath,
      },
    });
    archivoId = archivo.id;
  }

  await registrarFactura(prisma, {
    vencimientoId,
    montoFacturado: datos.monto,
    fechaVencimiento: datos.fechaVencimiento,
  });
  await prisma.emailIngesta.update({
    where: { id: ingesta.id },
    data: { estado: "PROCESADO", vencimientoId, archivoId, motivo: null },
  });
  refrescar();
}

export async function descartarIngestasAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(async (fd) => {
    const ids = z.array(z.string().min(1)).min(1).parse(fd.getAll("ingestaId"));
    await descartarIngestas(prisma, { ids });
    refrescar();
  })(prev, formData);
}

export async function descartarIngestaAction(formData: FormData) {
  const ingestaId = z.string().min(1).parse(formData.get("ingestaId"));
  await prisma.emailIngesta.update({
    where: { id: ingestaId },
    data: { estado: "DESCARTADO" },
  });
  refrescar();
}

// --- Recuperación: equivocarse sin SQL ---

export async function eliminarPagoAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(async (fd) => {
    const pagoId = z.string().min(1).parse(fd.get("pagoId"));
    await eliminarPago(prisma, { pagoId });
    refrescar();
  })(prev, formData);
}

export async function anularVencimientoAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(async (fd) => {
    const datos = z
      .object({ vencimientoId: z.string().min(1), motivo: z.string().min(1, "indicá el motivo") })
      .parse({ vencimientoId: fd.get("vencimientoId"), motivo: fd.get("motivo") });
    await anularVencimiento(prisma, datos);
    refrescar();
  })(prev, formData);
}

export async function desactivarObligacionAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(async (fd) => {
    const obligacionId = z.string().min(1).parse(fd.get("obligacionId"));
    await desactivarObligacion(prisma, { obligacionId });
    refrescar();
  })(prev, formData);
}

export async function eliminarObligacionAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(async (fd) => {
    const obligacionId = z.string().min(1).parse(fd.get("obligacionId"));
    await eliminarObligacion(prisma, { obligacionId });
    refrescar();
  })(prev, formData);
}

// --- Ingesta: administración de descartadas ---

export async function recuperarIngestaAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(async (fd) => {
    const ingestaId = z.string().min(1).parse(fd.get("ingestaId"));
    await recuperarIngesta(prisma, { ingestaId });
    refrescar();
  })(prev, formData);
}

export async function eliminarIngestaAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(async (fd) => {
    const ingestaId = z.string().min(1).parse(fd.get("ingestaId"));
    await eliminarIngesta(prisma, { ingestaId });
    refrescar();
  })(prev, formData);
}

// --- Edición y borrado seguro de entidades ---

export async function actualizarInmuebleAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(async (fd) => {
    const datos = z
      .object({
        inmuebleId: z.string().min(1),
        alias: z.string().min(1),
        direccion: z.string().min(1),
        localidad: z.string().optional(),
        partidaInmobiliaria: z.string().optional(),
      })
      .parse({
        inmuebleId: fd.get("inmuebleId"),
        alias: fd.get("alias"),
        direccion: fd.get("direccion"),
        localidad: opcional(fd.get("localidad")),
        partidaInmobiliaria: opcional(fd.get("partidaInmobiliaria")),
      });
    const { inmuebleId, ...resto } = datos;
    await actualizarInmueble(prisma, { inmuebleId, datos: resto });
    refrescar();
  })(prev, formData);
}

export async function desactivarInmuebleAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(async (fd) => {
    const inmuebleId = z.string().min(1).parse(fd.get("inmuebleId"));
    await desactivarInmueble(prisma, { inmuebleId });
    refrescar();
  })(prev, formData);
}

export async function eliminarInmuebleAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(async (fd) => {
    const inmuebleId = z.string().min(1).parse(fd.get("inmuebleId"));
    await eliminarInmueble(prisma, { inmuebleId });
    refrescar();
  })(prev, formData);
}

export async function actualizarCuentaAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(async (fd) => {
    const datos = z
      .object({
        cuentaId: z.string().min(1),
        identificador: z.string().min(1),
        nombreProveedor: z.string().optional(),
        titular: z.string().optional(),
        fechaRenovacionPoliza: isoDate.optional(),
      })
      .parse({
        cuentaId: fd.get("cuentaId"),
        identificador: fd.get("identificador"),
        nombreProveedor: opcional(fd.get("nombreProveedor")),
        titular: opcional(fd.get("titular")),
        fechaRenovacionPoliza: opcional(fd.get("fechaRenovacionPoliza")),
      });
    await actualizarCuentaServicio(prisma, {
      cuentaId: datos.cuentaId,
      datos: {
        identificador: datos.identificador,
        nombreProveedor: datos.nombreProveedor ?? null,
        titular: datos.titular ?? null,
        fechaRenovacionPoliza: datos.fechaRenovacionPoliza
          ? new Date(datos.fechaRenovacionPoliza)
          : null,
      },
    });
    refrescar();
  })(prev, formData);
}

export async function desactivarCuentaAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(async (fd) => {
    const cuentaId = z.string().min(1).parse(fd.get("cuentaId"));
    await desactivarCuentaServicio(prisma, { cuentaId });
    refrescar();
  })(prev, formData);
}

export async function eliminarCuentaAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(async (fd) => {
    const cuentaId = z.string().min(1).parse(fd.get("cuentaId"));
    await eliminarCuentaServicio(prisma, { cuentaId });
    refrescar();
  })(prev, formData);
}

export async function actualizarInquilinoAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(async (fd) => {
    const datos = z
      .object({
        inquilinoId: z.string().min(1),
        nombre: z.string().min(1),
        dni: z.string().optional(),
        cuitCuil: z.string().optional(),
        email: z.string().email().optional(),
        telefono: z.string().optional(),
      })
      .parse({
        inquilinoId: fd.get("inquilinoId"),
        nombre: fd.get("nombre"),
        dni: opcional(fd.get("dni")),
        cuitCuil: opcional(fd.get("cuitCuil")),
        email: opcional(fd.get("email")),
        telefono: opcional(fd.get("telefono")),
      });
    const { inquilinoId, ...resto } = datos;
    await actualizarInquilino(prisma, { inquilinoId, datos: resto });
    refrescar();
  })(prev, formData);
}

export async function eliminarInquilinoAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(async (fd) => {
    const inquilinoId = z.string().min(1).parse(fd.get("inquilinoId"));
    await eliminarInquilino(prisma, { inquilinoId });
    refrescar();
  })(prev, formData);
}

export async function actualizarContratoAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(async (fd) => {
    const datos = z
      .object({
        contratoId: z.string().min(1),
        fechaInicio: isoDate,
        fechaFin: isoDate,
        destino: z.enum(["VIVIENDA", "COMERCIAL", "TEMPORARIO"]),
        monedaAlquiler: z.enum(["ARS", "USD"]),
        montoAlquilerInicial: monto,
        diaVencimientoAlquiler: z.coerce.number().int().min(1).max(31),
        indicePactado: z.enum(["ICL", "IPC", "MANUAL", "NINGUNO"]),
        periodicidadAjusteMeses: z.coerce.number().int().positive().optional(),
      })
      .parse({
        contratoId: fd.get("contratoId"),
        fechaInicio: fd.get("fechaInicio"),
        fechaFin: fd.get("fechaFin"),
        destino: fd.get("destino"),
        monedaAlquiler: fd.get("monedaAlquiler"),
        montoAlquilerInicial: fd.get("montoAlquilerInicial"),
        diaVencimientoAlquiler: fd.get("diaVencimientoAlquiler"),
        indicePactado: fd.get("indicePactado"),
        periodicidadAjusteMeses: opcional(fd.get("periodicidadAjusteMeses")),
      });
    await actualizarContrato(prisma, {
      contratoId: datos.contratoId,
      datos: {
        fechaInicio: new Date(datos.fechaInicio),
        fechaFin: new Date(datos.fechaFin),
        destino: datos.destino,
        monedaAlquiler: datos.monedaAlquiler,
        montoAlquilerInicial: datos.montoAlquilerInicial,
        diaVencimientoAlquiler: datos.diaVencimientoAlquiler,
        indicePactado: datos.indicePactado,
        periodicidadAjusteMeses: datos.periodicidadAjusteMeses ?? null,
      },
    });
    refrescar();
  })(prev, formData);
}

export async function finalizarContratoAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(async (fd) => {
    const contratoId = z.string().min(1).parse(fd.get("contratoId"));
    await finalizarContrato(prisma, { contratoId });
    refrescar();
  })(prev, formData);
}

export async function actualizarObligacionAction(
  prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  return conEstado(async (fd) => {
    const datos = z
      .object({
        obligacionId: z.string().min(1),
        diaVencimiento: z.coerce.number().int().min(1).max(31).optional(),
        diasAlertaPrevia: z.coerce.number().int().min(0).max(60),
        requiereComprobante: z.coerce.boolean(),
        pagadorOperativo: z.enum(["PROPIETARIO", "INQUILINO"]),
        aCargoDe: z.enum(["PROPIETARIO", "INQUILINO"]),
      })
      .parse({
        obligacionId: fd.get("obligacionId"),
        diaVencimiento: opcional(fd.get("diaVencimiento")),
        diasAlertaPrevia: fd.get("diasAlertaPrevia"),
        requiereComprobante: fd.get("requiereComprobante") === "on",
        pagadorOperativo: fd.get("pagadorOperativo"),
        aCargoDe: fd.get("aCargoDe"),
      });
    const { obligacionId, ...resto } = datos;
    // Día solo aplica a ALQUILER; en servicios queda null (la fecha viene de la factura).
    await actualizarObligacion(prisma, {
      obligacionId,
      datos: { ...resto, diaVencimiento: resto.diaVencimiento ?? null },
    });
    refrescar();
  })(prev, formData);
}

// --- CRUDs mínimos ---

export async function crearInmuebleAction(formData: FormData) {
  const datos = z
    .object({
      alias: z.string().min(1),
      direccion: z.string().min(1),
      localidad: z.string().optional(),
      tipo: z.enum(["DEPARTAMENTO", "CASA", "LOCAL", "COCHERA", "OTRO"]),
      partidaInmobiliaria: z.string().optional(),
    })
    .parse({
      alias: formData.get("alias"),
      direccion: formData.get("direccion"),
      localidad: opcional(formData.get("localidad")),
      tipo: formData.get("tipo"),
      partidaInmobiliaria: opcional(formData.get("partidaInmobiliaria")),
    });
  await prisma.inmueble.create({ data: datos });
  refrescar();
}

export async function crearCuentaServicioAction(formData: FormData) {
  const datos = z
    .object({
      inmuebleId: z.string().min(1),
      proveedor: z.enum(["AYSA", "EDENOR", "EDESUR", "METROGAS", "ABL_AGIP", "EXPENSAS", "SEGURO", "INTERNET", "OTRO"]),
      identificador: z.string().min(1),
      nombreProveedor: z.string().optional(),
      titular: z.string().optional(),
      fechaRenovacionPoliza: isoDate.optional(),
    })
    .parse({
      inmuebleId: formData.get("inmuebleId"),
      proveedor: formData.get("proveedor"),
      identificador: formData.get("identificador"),
      nombreProveedor: opcional(formData.get("nombreProveedor")),
      titular: opcional(formData.get("titular")),
      fechaRenovacionPoliza: opcional(formData.get("fechaRenovacionPoliza")),
    });
  await prisma.cuentaServicio.create({
    data: {
      ...datos,
      fechaRenovacionPoliza: datos.fechaRenovacionPoliza
        ? new Date(datos.fechaRenovacionPoliza)
        : null,
    },
  });
  refrescar();
}

export async function crearInquilinoAction(formData: FormData) {
  const datos = z
    .object({
      nombre: z.string().min(1),
      tipo: z.enum(["PERSONA", "EMPRESA"]),
      dni: z.string().optional(),
      cuitCuil: z.string().optional(),
      email: z.string().email().optional(),
      telefono: z.string().optional(),
    })
    .parse({
      nombre: formData.get("nombre"),
      tipo: formData.get("tipo"),
      dni: opcional(formData.get("dni")),
      cuitCuil: opcional(formData.get("cuitCuil")),
      email: opcional(formData.get("email")),
      telefono: opcional(formData.get("telefono")),
    });
  await prisma.inquilino.create({ data: datos });
  refrescar();
}

export async function crearContratoAction(formData: FormData) {
  const datos = z
    .object({
      inmuebleId: z.string().min(1),
      inquilinoId: z.string().min(1),
      fechaInicio: isoDate,
      fechaFin: isoDate,
      destino: z.enum(["VIVIENDA", "COMERCIAL", "TEMPORARIO"]),
      monedaAlquiler: z.enum(["ARS", "USD"]),
      montoAlquilerInicial: monto,
      diaVencimientoAlquiler: z.coerce.number().int().min(1).max(31),
      periodicidadAjusteMeses: z.coerce.number().int().positive().optional(),
      indicePactado: z.enum(["ICL", "IPC", "MANUAL", "NINGUNO"]),
    })
    .parse({
      inmuebleId: formData.get("inmuebleId"),
      inquilinoId: formData.get("inquilinoId"),
      fechaInicio: formData.get("fechaInicio"),
      fechaFin: formData.get("fechaFin"),
      destino: formData.get("destino"),
      monedaAlquiler: formData.get("monedaAlquiler"),
      montoAlquilerInicial: formData.get("montoAlquilerInicial"),
      diaVencimientoAlquiler: formData.get("diaVencimientoAlquiler"),
      periodicidadAjusteMeses: opcional(formData.get("periodicidadAjusteMeses")),
      indicePactado: formData.get("indicePactado"),
    });

  const { inquilinoId, fechaInicio, fechaFin, ...resto } = datos;
  await prisma.contrato.create({
    data: {
      ...resto,
      // fechaFirma sin UI por ahora: se asume la fecha de inicio (plan aprobado)
      fechaFirma: new Date(fechaInicio),
      fechaInicio: new Date(fechaInicio),
      fechaFin: new Date(fechaFin),
      fechaBaseAjuste: datos.indicePactado === "NINGUNO" ? null : new Date(fechaInicio),
      estado: "VIGENTE",
      inquilinos: { create: { inquilinoId, rol: "TITULAR" } },
    },
  });
  refrescar();
}

export async function crearObligacionAction(formData: FormData) {
  const datos = z
    .object({
      contratoId: z.string().min(1),
      cuentaServicioId: z.string().optional(),
      tipo: z.enum([
        "ALQUILER", "AYSA", "EDENOR", "EDESUR", "METROGAS", "GAS", "ABL",
        "IMPUESTO_INMOBILIARIO", "EXPENSAS", "SEGURO_CAUCION", "SEGURO_INCENDIO", "INTERNET", "OTRO",
      ]),
      pagadorOperativo: z.enum(["PROPIETARIO", "INQUILINO"]),
      aCargoDe: z.enum(["PROPIETARIO", "INQUILINO"]),
      requiereComprobante: z.coerce.boolean(),
      periodicidad: z.enum(["MENSUAL", "BIMESTRAL", "TRIMESTRAL", "SEMESTRAL", "ANUAL"]),
      // Día solo para ALQUILER; en servicios la fecha llega con la factura.
      diaVencimiento: z.coerce.number().int().min(1).max(31).optional(),
      descripcion: z.string().optional(),
    })
    .parse({
      contratoId: formData.get("contratoId"),
      cuentaServicioId: opcional(formData.get("cuentaServicioId")),
      tipo: formData.get("tipo"),
      pagadorOperativo: formData.get("pagadorOperativo"),
      aCargoDe: formData.get("aCargoDe"),
      requiereComprobante: formData.get("requiereComprobante") === "on",
      periodicidad: formData.get("periodicidad"),
      diaVencimiento: opcional(formData.get("diaVencimiento")),
      descripcion: opcional(formData.get("descripcion")),
    });
  // montoTipo derivado: ALQUILER es FIJO (monto del contrato); el resto VARIABLE
  // (monto NULL hasta facturar). Ya no se elige a mano ni se carga "estimado".
  await prisma.obligacionRecurrente.create({
    data: { ...datos, montoTipo: datos.tipo === "ALQUILER" ? "FIJO" : "VARIABLE" },
  });
  // Materializar en el acto: una obligación recién creada debe tener sus
  // vencimientos disponibles ya (para ingesta/dashboard), sin esperar al worker
  // de las 07:00. Es idempotente (UNIQUE(obligacionId, periodoDesde) + skipDuplicates).
  await materializarVencimientos(prisma, { hoy: hoyISO() });
  refrescar();
}
