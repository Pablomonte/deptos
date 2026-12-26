// Edición y borrado SEGURO de entidades.
// Regla: "eliminar" con historial = DESACTIVAR. El borrado físico solo procede
// sin relaciones; nunca se pierde información contable.
import type {
  DestinoContrato,
  IndiceAjuste,
  Moneda,
  Prisma,
  PrismaClient,
} from "@/generated/prisma/client";
import { recalcularAjustesDesdeInicial } from "./ajustes-flujo";
import { Decimal } from "./decimal";

// ----------------------------- Inmueble -----------------------------

export async function actualizarInmueble(
  prisma: PrismaClient,
  opts: { inmuebleId: string; datos: Pick<Prisma.InmuebleUpdateInput, "alias" | "direccion" | "localidad" | "provincia" | "partidaInmobiliaria" | "notas"> },
) {
  await prisma.inmueble.update({ where: { id: opts.inmuebleId }, data: opts.datos });
}

export async function desactivarInmueble(prisma: PrismaClient, opts: { inmuebleId: string }) {
  await prisma.inmueble.update({ where: { id: opts.inmuebleId }, data: { activo: false } });
}

export async function eliminarInmueble(prisma: PrismaClient, opts: { inmuebleId: string }) {
  const [contratos, cuentas] = await Promise.all([
    prisma.contrato.count({ where: { inmuebleId: opts.inmuebleId } }),
    prisma.cuentaServicio.count({ where: { inmuebleId: opts.inmuebleId } }),
  ]);
  if (contratos > 0 || cuentas > 0) {
    throw new Error(
      `El inmueble tiene historial (${contratos} contratos, ${cuentas} cuentas): desactivalo en su lugar`,
    );
  }
  await prisma.inmueble.delete({ where: { id: opts.inmuebleId } });
}

// ----------------------------- CuentaServicio -----------------------------

export async function actualizarCuentaServicio(
  prisma: PrismaClient,
  opts: {
    cuentaId: string;
    datos: Pick<
      Prisma.CuentaServicioUpdateInput,
      "identificador" | "nombreProveedor" | "titular" | "fechaRenovacionPoliza" | "notas"
    >;
  },
) {
  await prisma.cuentaServicio.update({ where: { id: opts.cuentaId }, data: opts.datos });
}

export async function desactivarCuentaServicio(prisma: PrismaClient, opts: { cuentaId: string }) {
  await prisma.cuentaServicio.update({ where: { id: opts.cuentaId }, data: { activo: false } });
}

export async function eliminarCuentaServicio(prisma: PrismaClient, opts: { cuentaId: string }) {
  const obligaciones = await prisma.obligacionRecurrente.count({
    where: { cuentaServicioId: opts.cuentaId },
  });
  if (obligaciones > 0) {
    throw new Error(
      `La cuenta tiene ${obligaciones} obligaciones asociadas: desactivala en su lugar`,
    );
  }
  await prisma.cuentaServicio.delete({ where: { id: opts.cuentaId } });
}

// ----------------------------- Inquilino -----------------------------

export async function actualizarInquilino(
  prisma: PrismaClient,
  opts: {
    inquilinoId: string;
    datos: Pick<Prisma.InquilinoUpdateInput, "nombre" | "dni" | "cuitCuil" | "email" | "telefono" | "notas">;
  },
) {
  await prisma.inquilino.update({ where: { id: opts.inquilinoId }, data: opts.datos });
}

export async function eliminarInquilino(prisma: PrismaClient, opts: { inquilinoId: string }) {
  const contratos = await prisma.contratoInquilino.count({
    where: { inquilinoId: opts.inquilinoId },
  });
  if (contratos > 0) {
    throw new Error(`El inquilino figura en ${contratos} contratos: no se puede borrar`);
  }
  await prisma.inquilino.delete({ where: { id: opts.inquilinoId } });
}

// ----------------------------- Contrato -----------------------------

export async function actualizarContrato(
  prisma: PrismaClient,
  opts: {
    contratoId: string;
    datos: {
      fechaInicio?: Date;
      fechaFin?: Date;
      diaVencimientoAlquiler?: number;
      montoAlquilerInicial?: Prisma.Decimal | string;
      monedaAlquiler?: Moneda;
      destino?: DestinoContrato;
      indicePactado?: IndiceAjuste;
      periodicidadAjusteMeses?: number | null;
      notas?: string | null;
    };
  },
) {
  const { datos } = opts;
  const data: Prisma.ContratoUpdateInput = { ...datos };

  // fechaBaseAjuste es derivada: sigue al inicio cuando hay índice pactado;
  // NINGUNO la anula. (Mismo criterio que al crear el contrato.)
  if (datos.indicePactado === "NINGUNO") {
    data.fechaBaseAjuste = null;
  } else if (datos.fechaInicio && datos.indicePactado) {
    data.fechaBaseAjuste = datos.fechaInicio;
  }

  await prisma.$transaction(async (tx) => {
    const actual = await tx.contrato.findUniqueOrThrow({
      where: { id: opts.contratoId },
      select: { montoAlquilerInicial: true },
    });
    await tx.contrato.update({ where: { id: opts.contratoId }, data });

    // Corregir el monto inicial recalcula las propuestas (base derivada del nuevo
    // inicial); las aplicadas siguen aplicadas pero reescriben sus alquileres.
    if (
      datos.montoAlquilerInicial !== undefined &&
      !new Decimal(datos.montoAlquilerInicial).equals(actual.montoAlquilerInicial)
    ) {
      await recalcularAjustesDesdeInicial(tx, { contratoId: opts.contratoId });
    }
  });
}

/** VIGENTE → FINALIZADO + desactiva las obligaciones (no materializa más). */
export async function finalizarContrato(prisma: PrismaClient, opts: { contratoId: string }) {
  await prisma.$transaction(async (tx) => {
    await tx.contrato.update({
      where: { id: opts.contratoId },
      data: { estado: "FINALIZADO" },
    });
    await tx.obligacionRecurrente.updateMany({
      where: { contratoId: opts.contratoId },
      data: { activa: false },
    });
  });
}

// ----------------------------- Obligación -----------------------------

/** Editar la plantilla afecta SOLO materializaciones futuras (snapshots intactos). */
export async function actualizarObligacion(
  prisma: PrismaClient,
  opts: {
    obligacionId: string;
    datos: Pick<
      Prisma.ObligacionRecurrenteUpdateInput,
      | "montoEstimado"
      | "diaVencimiento"
      | "diasAlertaPrevia"
      | "requiereComprobante"
      | "pagadorOperativo"
      | "aCargoDe"
      | "descripcion"
    >;
  },
) {
  await prisma.obligacionRecurrente.update({
    where: { id: opts.obligacionId },
    data: opts.datos,
  });
}

/**
 * Borrado FÍSICO de una obligación junto con sus vencimientos. Solo procede si
 * NINGÚN vencimiento tiene historial (factura recibida, pago aplicado, archivo,
 * comprobante presentado/verificado/rechazado o anulación); con historial →
 * desactivala (no se pierde información contable).
 */
export async function eliminarObligacion(prisma: PrismaClient, opts: { obligacionId: string }) {
  const conHistorial = await prisma.vencimiento.count({
    where: {
      obligacionId: opts.obligacionId,
      OR: [
        { facturaRecibida: true },
        { aplicaciones: { some: {} } },
        { archivos: { some: {} } },
        { estadoPago: "ANULADO" },
        { comprobanteEstado: { in: ["PRESENTADO", "VERIFICADO", "RECHAZADO"] } },
      ],
    },
  });
  if (conHistorial > 0) {
    throw new Error(
      `La obligación tiene ${conHistorial} vencimientos con historial (facturas/pagos/comprobantes): desactivala en su lugar`,
    );
  }
  await prisma.$transaction(async (tx) => {
    await tx.vencimiento.deleteMany({ where: { obligacionId: opts.obligacionId } });
    await tx.obligacionRecurrente.delete({ where: { id: opts.obligacionId } });
  });
}
