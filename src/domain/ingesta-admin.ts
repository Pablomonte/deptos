// Administración de la cola de ingesta: recuperar/borrar descartadas y
// análisis de candidatos para la asignación manual en revisión.
import type { PrismaClient } from "@/generated/prisma/client";
import { toIso } from "./fechas";
import { normalizarIdentificador } from "./extractores";
import {
  fechaVencimientoDelPeriodo,
  generarPeriodos,
  type Periodicidad,
} from "./periodos";

export async function recuperarIngesta(prisma: PrismaClient, opts: { ingestaId: string }) {
  const ingesta = await prisma.emailIngesta.findUniqueOrThrow({ where: { id: opts.ingestaId } });
  if (ingesta.estado !== "DESCARTADO") {
    throw new Error("Solo se recuperan ingestas descartadas");
  }
  await prisma.emailIngesta.update({
    where: { id: ingesta.id },
    data: { estado: "REVISION" },
  });
}

/** Borrado definitivo: SOLO descartadas (las procesadas son historial contable). */
export async function eliminarIngesta(prisma: PrismaClient, opts: { ingestaId: string }) {
  const ingesta = await prisma.emailIngesta.findUniqueOrThrow({ where: { id: opts.ingestaId } });
  if (ingesta.estado !== "DESCARTADO") {
    throw new Error("Solo se borran ingestas descartadas; descartala primero");
  }
  await prisma.emailIngesta.delete({ where: { id: ingesta.id } });
}

export type GrupoIngesta = "revisar" | "ajena" | "no_factura";

/**
 * En qué grupo de la cola se MUESTRA un mail en revisión (sigue en REVISION: nada
 * se descarta solo). Ante la duda, "revisar". La confirmación de reenvío de Gmail
 * no es una factura, pero pide una acción: no se esconde.
 */
export function clasificarIngesta(i: {
  asunto: string;
  payload: Record<string, unknown>;
  tieneCuenta: boolean;
}): GrupoIngesta {
  const { payload: p } = i;
  if (i.tieneCuenta) return "revisar";
  const pareceFactura =
    Boolean(p.monto || p.fechaVencimiento || p.storagePath) ||
    /factura|vencimiento|expensa|liquidaci|boleta|cup[oó]n|pago|deuda|p[oó]liza|reenv[ií]o/i.test(i.asunto);
  if (!pareceFactura) return "no_factura";
  return p.identificador || p.domicilio ? "ajena" : "revisar";
}

/** Descarta varias de la cola a la vez (recuperables, como cualquier descartada). */
export async function descartarIngestas(prisma: PrismaClient, opts: { ids: string[] }) {
  const { count } = await prisma.emailIngesta.updateMany({
    where: { id: { in: opts.ids }, estado: "REVISION" },
    data: { estado: "DESCARTADO" },
  });
  return { descartadas: count };
}

export interface UltimaRevision {
  fecha: Date;
  /** Hace más de 24 h: probablemente el worker no esté corriendo. */
  atrasada: boolean;
  error: string | null;
  procesados: number;
  revision: number;
  errores: number;
}

/** Última corrida TERMINADA de revisar_casilla (worker o botón); null si nunca corrió. */
export async function ultimaRevisionCasilla(
  prisma: PrismaClient,
  opts: { ahora: Date },
): Promise<UltimaRevision | null> {
  const run = await prisma.jobRun.findFirst({
    where: { job: "revisar_casilla", fin: { not: null } },
    orderBy: { inicio: "desc" },
  });
  if (!run) return null;
  const m = (run.metricas ?? {}) as Record<string, unknown>;
  const error =
    run.estado === "ERROR"
      ? (run.error ?? "Error desconocido")
      : m.configurada === false
        ? "La casilla no está configurada (IMAP_USER / IMAP_PASS)"
        : null;
  return {
    fecha: run.inicio,
    atrasada: opts.ahora.getTime() - run.inicio.getTime() > 24 * 60 * 60 * 1000,
    error,
    procesados: Number(m.procesados ?? 0),
    revision: Number(m.revision ?? 0),
    errores: Number(m.errores ?? 0),
  };
}

export interface CandidatosIngesta {
  cuenta: { id: string; proveedor: string; identificador: string; inmuebleAlias: string } | null;
  obligaciones: { id: string; tipo: string }[];
  vencimientos: {
    id: string;
    obligacionId: string;
    label: string;
    fechaVencimiento: string;
  }[];
  /** Períodos pasados SIN vencimiento de las obligaciones que matchean, para
   *  cargar facturas vencidas (la materialización normal solo va hacia adelante). */
  periodosPasados: {
    obligacionId: string;
    periodoDesde: string;
    periodoLabel: string;
    fechaVencimiento: string;
    label: string;
  }[];
}

/**
 * Con el identificador extraído (si lo hay) infiere cuenta y obligaciones, y
 * pre-filtra los vencimientos candidatos; sin match, devuelve todos los
 * FACTURA_PENDIENTE como fallback (asignación totalmente manual).
 * Además propone los períodos pasados sin vencimiento de las obligaciones que
 * matchean (desde el inicio de la obligación hasta hoy) para carga retroactiva.
 */
export async function analizarCandidatos(
  prisma: PrismaClient,
  payload: Record<string, unknown>,
  opts: { hoy: string },
): Promise<CandidatosIngesta> {
  const crudo = typeof payload.identificador === "string" ? payload.identificador : null;
  const objetivo = crudo ? normalizarIdentificador(crudo) : null;

  let cuenta: CandidatosIngesta["cuenta"] = null;
  let obligaciones: CandidatosIngesta["obligaciones"] = [];
  let periodosPasados: CandidatosIngesta["periodosPasados"] = [];

  const cuentaId = typeof payload.cuentaId === "string" ? payload.cuentaId : null;

  if (objetivo || cuentaId) {
    const cuentas = await prisma.cuentaServicio.findMany({
      where: { activo: true },
      include: { inmueble: true },
    });
    // cuentaId: ya reconocida al ingresar (p. ej. por domicilio, sin nº de cuenta)
    const match =
      cuentas.find((c) => c.id === cuentaId) ??
      cuentas.find((c) => normalizarIdentificador(c.identificador) === objetivo);
    if (match) {
      cuenta = {
        id: match.id,
        proveedor: match.proveedor,
        identificador: match.identificador,
        inmuebleAlias: match.inmueble.alias,
      };
      const obligacionesFull = await prisma.obligacionRecurrente.findMany({
        where: { cuentaServicioId: match.id, activa: true },
        include: { contrato: true, vencimientos: { select: { periodoDesde: true } } },
      });
      obligaciones = obligacionesFull.map((o) => ({ id: o.id, tipo: o.tipo }));
      periodosPasados = obligacionesFull.flatMap((o) => {
        const ancla = toIso(o.vigenteDesde ?? o.contrato.fechaInicio);
        const yaMaterializados = new Set(o.vencimientos.map((v) => toIso(v.periodoDesde)));
        const dia = o.diaVencimiento ?? o.contrato.diaVencimientoAlquiler;
        return generarPeriodos({
          periodicidad: o.periodicidad as Periodicidad,
          ancla,
          hasta: opts.hoy,
        })
          .filter((p) => !yaMaterializados.has(p.desde))
          .map((p) => {
            const fechaVencimiento = fechaVencimientoDelPeriodo(p.desde, dia);
            return {
              obligacionId: o.id,
              periodoDesde: p.desde,
              periodoLabel: p.label,
              fechaVencimiento,
              label: `${cuenta!.inmuebleAlias} · ${o.tipo} · ${p.label} (vence ${fechaVencimiento})`,
            };
          });
      });
      // más reciente primero (la "última" factura vencida es la de arriba)
      periodosPasados.sort((a, b) => (a.periodoDesde < b.periodoDesde ? 1 : -1));
    }
  }

  const vencimientos = await prisma.vencimiento.findMany({
    where: {
      estadoFactura: "FACTURA_PENDIENTE",
      estadoPago: { not: "ANULADO" },
      ...(obligaciones.length > 0 ? { obligacionId: { in: obligaciones.map((o) => o.id) } } : {}),
    },
    include: { obligacion: true, contrato: { include: { inmueble: true } } },
    orderBy: { fechaVencimiento: "asc" },
  });

  return {
    cuenta,
    obligaciones,
    vencimientos: vencimientos.map((v) => ({
      id: v.id,
      obligacionId: v.obligacionId,
      label: `${v.contrato.inmueble.alias} · ${v.obligacion.tipo} · ${v.periodoLabel} (vence ${toIso(v.fechaVencimiento)})`,
      fechaVencimiento: toIso(v.fechaVencimiento),
    })),
    periodosPasados,
  };
}
