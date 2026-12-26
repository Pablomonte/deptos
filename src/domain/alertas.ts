// Alertas: generación idempotente (UNIQUE refTipo+refId+tipo+canal) y
// procesamiento con retries/backoff. El envío re-chequea la condición:
// una alerta de algo ya pagado/presentado se descarta sin ruido.
import type {
  Alerta,
  CanalAlerta,
  Prisma,
  PrismaClient,
  TipoAlerta,
} from "@/generated/prisma/client";
import { addDays, toDate, toIso } from "./fechas";

const NO_PAGADO = ["SIN_PAGOS", "PARCIAL"] as const;

type VencimientoConContexto = Prisma.VencimientoGetPayload<{
  include: { obligacion: true; contrato: { include: { inmueble: true } } };
}>;

function mensajeDe(tipo: TipoAlerta, v: VencimientoConContexto): string {
  const donde = `[${v.contrato.inmueble.alias}] ${v.obligacion.tipo} ${v.periodoLabel}`;
  const monto = v.montoFacturado ?? v.montoEsperado;
  const montoTxt = monto ? `${monto.toFixed(2)} ${v.moneda}` : "monto a confirmar";
  const fecha = toIso(v.fechaVencimiento);

  switch (tipo) {
    case "VENCIMIENTO_PROXIMO":
      return `${donde} vence el ${fecha} (${montoTxt}). Paga: ${v.pagadorOperativo}.`;
    case "VENCIDO":
      return `${donde} VENCIÓ el ${fecha} y sigue impago (${montoTxt}).`;
    case "COMPROBANTE_FALTANTE":
      return `${donde}: falta el comprobante (venció el ${fecha}; presenta: ${v.pagadorOperativo}).`;
    case "FACTURA_FALTANTE":
      return `${donde}: aún sin factura y vence el ${fecha}.`;
    default:
      return donde;
  }
}

export interface ResultadoGeneracion {
  creadas: number;
}

export async function generarAlertas(
  prisma: PrismaClient,
  opts: { hoy: string; canales: CanalAlerta[]; diasAnticipacionFactura?: number },
): Promise<ResultadoGeneracion> {
  const hoy = toDate(opts.hoy);
  const include = {
    obligacion: true,
    contrato: { include: { inmueble: true } },
  } satisfies Prisma.VencimientoInclude;

  const [proximos, vencidos, sinComprobante, sinFactura] = await Promise.all([
    // VENCIMIENTO_PROXIMO: todo lo impago aún no vencido; programada = venc - diasAlertaPrevia
    prisma.vencimiento.findMany({
      where: { estadoPago: { in: [...NO_PAGADO] }, fechaVencimiento: { gte: hoy } },
      include,
    }),
    prisma.vencimiento.findMany({
      where: { estadoPago: { in: [...NO_PAGADO] }, fechaVencimiento: { lt: hoy } },
      include,
    }),
    prisma.vencimiento.findMany({
      where: {
        requiereComprobante: true,
        comprobanteEstado: { in: ["PENDIENTE", "RECHAZADO"] },
        estadoPago: { not: "ANULADO" },
        fechaVencimiento: { lt: hoy },
      },
      include,
    }),
    prisma.vencimiento.findMany({
      where: {
        estadoFactura: "FACTURA_PENDIENTE",
        estadoPago: { not: "ANULADO" },
        fechaVencimiento: { lte: toDate(addDays(opts.hoy, opts.diasAnticipacionFactura ?? 10)) },
      },
      include,
    }),
  ]);

  const filas: Prisma.AlertaCreateManyInput[] = [];
  const agregar = (tipo: TipoAlerta, v: VencimientoConContexto, fechaProgramada: string) => {
    for (const canal of opts.canales) {
      filas.push({
        refTipo: "VENCIMIENTO",
        refId: v.id,
        tipo,
        canal,
        fechaProgramada: toDate(fechaProgramada),
        mensaje: mensajeDe(tipo, v),
      });
    }
  };

  for (const v of proximos) {
    const dias = v.obligacion.diasAlertaPrevia;
    agregar("VENCIMIENTO_PROXIMO", v, addDays(toIso(v.fechaVencimiento), -dias));
  }
  for (const v of vencidos) agregar("VENCIDO", v, opts.hoy);
  for (const v of sinComprobante) agregar("COMPROBANTE_FALTANTE", v, opts.hoy);
  for (const v of sinFactura) agregar("FACTURA_FALTANTE", v, opts.hoy);

  const { count } = await prisma.alerta.createMany({ data: filas, skipDuplicates: true });
  return { creadas: count };
}

/** ¿Sigue valiendo la pena enviar esta alerta? */
async function condicionVigente(prisma: PrismaClient, alerta: Alerta): Promise<boolean> {
  if (alerta.refTipo !== "VENCIMIENTO") return true;
  const v = await prisma.vencimiento.findUnique({ where: { id: alerta.refId } });
  if (!v) return false;

  switch (alerta.tipo) {
    case "VENCIMIENTO_PROXIMO":
    case "VENCIDO":
      return v.estadoPago === "SIN_PAGOS" || v.estadoPago === "PARCIAL";
    case "COMPROBANTE_FALTANTE":
      return (
        v.estadoPago !== "ANULADO" &&
        (v.comprobanteEstado === "PENDIENTE" || v.comprobanteEstado === "RECHAZADO")
      );
    case "FACTURA_FALTANTE":
      return v.estadoPago !== "ANULADO" && v.estadoFactura === "FACTURA_PENDIENTE";
    default:
      return true;
  }
}

export type Notificador = (mensaje: string) => Promise<void>;

export interface ResultadoProcesamiento {
  enviadas: number;
  descartadas: number;
  fallidas: number;
}

const BACKOFF_BASE_MS = 15 * 60_000; // 15 min, duplica por intento

export async function procesarAlertas(
  prisma: PrismaClient,
  opts: {
    ahora: Date;
    notificadores: Partial<Record<CanalAlerta, Notificador>>;
    maxAttempts?: number;
  },
): Promise<ResultadoProcesamiento> {
  const maxAttempts = opts.maxAttempts ?? 5;
  const canales = Object.keys(opts.notificadores) as CanalAlerta[];

  const pendientes = await prisma.alerta.findMany({
    where: {
      estado: "PENDIENTE",
      canal: { in: canales },
      fechaProgramada: { lte: toDate(toIso(opts.ahora)) },
      OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: opts.ahora } }],
    },
    orderBy: { fechaProgramada: "asc" },
  });

  const res: ResultadoProcesamiento = { enviadas: 0, descartadas: 0, fallidas: 0 };

  for (const alerta of pendientes) {
    if (!(await condicionVigente(prisma, alerta))) {
      await prisma.alerta.update({
        where: { id: alerta.id },
        data: { estado: "DESCARTADA" },
      });
      res.descartadas++;
      continue;
    }

    const enviar = opts.notificadores[alerta.canal];
    if (!enviar) continue; // canal no configurado: queda PENDIENTE

    try {
      await enviar(alerta.mensaje ?? "");
      await prisma.alerta.update({
        where: { id: alerta.id },
        data: { estado: "ENVIADA", enviadaAt: opts.ahora },
      });
      res.enviadas++;
    } catch (error) {
      const attempts = alerta.attempts + 1;
      const agotada = attempts >= maxAttempts;
      await prisma.alerta.update({
        where: { id: alerta.id },
        data: {
          attempts,
          lastError: String(error),
          estado: agotada ? "DESCARTADA" : "PENDIENTE",
          nextRetryAt: agotada
            ? null
            : new Date(opts.ahora.getTime() + BACKOFF_BASE_MS * 2 ** alerta.attempts),
        },
      });
      res.fallidas++;
    }
  }

  return res;
}
