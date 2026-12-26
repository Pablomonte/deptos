// Flujo de ajustes contra la DB: proponer en hitos (automático) y aplicar
// (SIEMPRE con confirmación humana). El cálculo puro vive en ajustes.ts.
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import {
  type AjusteAplicable,
  calcularCoeficiente,
  coeficienteIpcSuma,
  hitosDeAjuste,
  inicioPeriodoQueContiene,
  montoAjustado,
  montoVigente,
} from "./ajustes";
import { addDays, toDate, toIso } from "./fechas";
import { ultimosValores, valorIndiceA } from "./indices";
import { recalcularEstadoPago } from "./pagos";

export async function proponerAjustes(
  prisma: PrismaClient,
  opts: { hoy: string; ventanaDias?: number },
): Promise<{ propuestos: number }> {
  const ventanaDias = opts.ventanaDias ?? 30;
  const contratos = await prisma.contrato.findMany({
    where: {
      estado: "VIGENTE",
      indicePactado: { in: ["ICL", "IPC"] },
      periodicidadAjusteMeses: { not: null },
      fechaBaseAjuste: { not: null },
    },
    include: { ajustes: true },
  });

  let propuestos = 0;

  for (const contrato of contratos) {
    const fechaBase = toIso(contrato.fechaBaseAjuste!);
    const horizonte = addDays(opts.hoy, ventanaDias);
    const finContrato = toIso(contrato.fechaFin);
    const hitos = hitosDeAjuste({
      fechaBase,
      periodicidadMeses: contrato.periodicidadAjusteMeses,
      hasta: horizonte < finContrato ? horizonte : finContrato,
    });

    // El próximo hito de la cadena: el primero sin ajuste APLICADO. Mientras su
    // propuesta siga pendiente se REFRESCA con datos nuevos del índice (solo se
    // congela al aplicarla); los hitos siguientes esperan (no se encadena sobre
    // un monto no confirmado).
    const aplicados = new Set(
      contrato.ajustes.filter((a) => a.aplicado).map((a) => toIso(a.periodoDesde)),
    );
    const pendiente = hitos.find((h) => !aplicados.has(h));
    if (!pendiente) continue;

    const propuestaExistente = contrato.ajustes.find(
      (a) => !a.aplicado && toIso(a.periodoDesde) === pendiente,
    );
    // Propuesta pendiente en otro hito (p.ej. cambió fechaBaseAjuste): no tocar.
    if (contrato.ajustes.some((a) => !a.aplicado && toIso(a.periodoDesde) !== pendiente)) continue;

    const indice = contrato.indicePactado as "ICL" | "IPC";
    const meses = contrato.periodicidadAjusteMeses!;

    // Coeficiente según el índice pactado:
    // - IPC: 1 + SUMA de las variaciones mensuales de los `meses` meses
    //   inmediatamente ANTERIORES al hito (convención del contrato; ver
    //   coeficienteIpcSuma). Anclado al hito (no a `hoy`): el ajuste es el mismo
    //   se corra a tiempo o atrasado, y nunca usa meses posteriores al hito.
    // - ICL: ratio valor(hito) / valor(hito anterior de la cadena, o base si es el 1º).
    let coeficiente: string;
    if (indice === "IPC") {
      const niveles = await ultimosValores(prisma, "IPC", meses + 1, addDays(pendiente, -1));
      const coef = coeficienteIpcSuma({ nivelesAsc: niveles.map((v) => v.valor.toString()), meses });
      if (!coef) continue; // aún no hay meses suficientes publicados: próxima corrida
      coeficiente = coef;
    } else {
      const idx = hitos.indexOf(pendiente);
      const fechaRefBase = idx === 0 ? fechaBase : hitos[idx - 1];
      const [vBase, vHito] = await Promise.all([
        valorIndiceA(prisma, "ICL", fechaRefBase),
        valorIndiceA(prisma, "ICL", pendiente),
      ]);
      if (!vBase || !vHito) continue; // sin datos: reintenta la próxima corrida
      coeficiente = calcularCoeficiente(vBase.valor.toString(), vHito.valor.toString());
    }

    const montoAnterior = montoVigente({
      montoInicial: contrato.montoAlquilerInicial.toString(),
      ajustes: contrato.ajustes.map((a) => ({
        fechaEfectiva: toIso(a.fechaEfectiva),
        montoNuevo: a.montoNuevo.toString(),
        aplicado: a.aplicado,
      })),
      fecha: pendiente,
    });
    const datos = {
      moneda: contrato.monedaAlquiler,
      indiceUsado: indice,
      coeficiente,
      montoAnterior,
      montoNuevo: montoAjustado(montoAnterior, coeficiente),
    } satisfies Partial<Prisma.AjusteAlquilerUncheckedCreateInput>;

    if (propuestaExistente) {
      await prisma.ajusteAlquiler.update({ where: { id: propuestaExistente.id }, data: datos });
    } else {
      await prisma.ajusteAlquiler.create({
        data: {
          ...datos,
          contratoId: contrato.id,
          fechaEfectiva: toDate(pendiente),
          periodoDesde: toDate(pendiente),
          aplicado: false,
        },
      });
      propuestos++;
    }
  }

  return { propuestos };
}

/** Confirmación humana: aplica el ajuste a los alquileres futuros impagos. */
export async function aplicarAjuste(
  prisma: PrismaClient,
  opts: { ajusteId: string },
): Promise<{ actualizados: number }> {
  return prisma.$transaction(async (tx) => {
    const ajuste = await tx.ajusteAlquiler.findUniqueOrThrow({
      where: { id: opts.ajusteId },
      include: { contrato: { select: { fechaInicio: true } } },
    });
    if (ajuste.aplicado) throw new Error("El ajuste ya fue aplicado");

    // Alinear a la grilla del alquiler por las dudas (propuestas legadas sin
    // alinear): garantiza que aplicar y materializar coincidan.
    const alineada = inicioPeriodoQueContiene(toIso(ajuste.contrato.fechaInicio), toIso(ajuste.fechaEfectiva));
    const periodoDesde =
      alineada === toIso(ajuste.periodoDesde) ? ajuste.periodoDesde : toDate(alineada);

    await tx.ajusteAlquiler.update({
      where: { id: ajuste.id },
      data: { aplicado: true, fechaEfectiva: toDate(alineada), periodoDesde },
    });

    const objetivos = await tx.vencimiento.findMany({
      where: {
        contratoId: ajuste.contratoId,
        obligacion: { tipo: "ALQUILER" },
        periodoDesde: { gte: periodoDesde },
        estadoPago: { in: ["SIN_PAGOS", "PARCIAL"] }, // pagados/anulados intactos
      },
    });

    for (const v of objetivos) {
      await tx.vencimiento.update({
        where: { id: v.id },
        data: { montoEsperado: ajuste.montoNuevo },
      });
      await recalcularEstadoPago(tx, v.id);
    }

    return { actualizados: objetivos.length };
  });
}

/**
 * Recalcula TODAS las propuestas del contrato desde el monto inicial actual
 * (se llama al corregir `montoAlquilerInicial`). El `montoAnterior` es derivado:
 * se recomputa encadenando los ajustes aplicados previos. Para ICL/IPC el
 * `montoNuevo` se recalcula con el coeficiente guardado; para MANUAL se respeta
 * el monto fijado a mano. Las propuestas aplicadas SIGUEN aplicadas y, como su
 * monto cambió, se reescribe el `montoEsperado` de sus alquileres futuros
 * impagos (igual que aplicarAjuste; pagados/anulados intactos).
 * Debe correr dentro de la misma transacción que actualiza el contrato.
 */
export async function recalcularAjustesDesdeInicial(
  tx: Prisma.TransactionClient,
  opts: { contratoId: string },
): Promise<void> {
  const contrato = await tx.contrato.findUniqueOrThrow({
    where: { id: opts.contratoId },
    include: { ajustes: { orderBy: [{ fechaEfectiva: "asc" }, { periodoDesde: "asc" }] } },
  });
  const montoInicial = contrato.montoAlquilerInicial.toString();

  // Recompute en orden cronológico: cada ajuste usa los anteriores ya recomputados.
  const recomputados: AjusteAplicable[] = [];
  for (const a of contrato.ajustes) {
    const montoAnterior = montoVigente({
      montoInicial,
      ajustes: recomputados,
      fecha: toIso(a.fechaEfectiva),
    });
    const montoNuevo =
      a.indiceUsado === "MANUAL" || !a.coeficiente
        ? a.montoNuevo.toString()
        : montoAjustado(montoAnterior, a.coeficiente.toString());
    await tx.ajusteAlquiler.update({ where: { id: a.id }, data: { montoAnterior, montoNuevo } });
    recomputados.push({ fechaEfectiva: toIso(a.fechaEfectiva), montoNuevo, aplicado: a.aplicado });
  }

  // Reescribir los alquileres impagos afectados por cada ajuste aplicado, en
  // orden cronológico (los posteriores pisan a los anteriores donde corresponde).
  for (let i = 0; i < contrato.ajustes.length; i++) {
    const a = contrato.ajustes[i];
    if (!a.aplicado) continue;
    const objetivos = await tx.vencimiento.findMany({
      where: {
        contratoId: opts.contratoId,
        obligacion: { tipo: "ALQUILER" },
        periodoDesde: { gte: a.periodoDesde },
        estadoPago: { in: ["SIN_PAGOS", "PARCIAL"] },
      },
    });
    for (const v of objetivos) {
      await tx.vencimiento.update({
        where: { id: v.id },
        data: { montoEsperado: recomputados[i].montoNuevo },
      });
      await recalcularEstadoPago(tx, v.id);
    }
  }
}

/**
 * Reparación de datos: re-alinea ajustes "legados" cuyo periodoDesde/fechaEfectiva
 * no caen en la grilla de períodos del contrato (creados antes de alinear los
 * manuales) y re-sincroniza los alquileres impagos afectados. Idempotente:
 * los ya alineados no cambian. Sin `contratoId` recorre todos los contratos.
 */
export async function realinearAjustes(
  prisma: PrismaClient,
  opts: { contratoId?: string } = {},
): Promise<{ contratos: number }> {
  const contratos = await prisma.contrato.findMany({
    where: opts.contratoId ? { id: opts.contratoId } : {},
    include: { ajustes: true },
  });

  let tocados = 0;
  for (const c of contratos) {
    const ancla = toIso(c.fechaInicio);
    const desalineados = c.ajustes.filter((a) => {
      const alineada = inicioPeriodoQueContiene(ancla, toIso(a.fechaEfectiva));
      return alineada !== toIso(a.periodoDesde) || alineada !== toIso(a.fechaEfectiva);
    });
    if (desalineados.length === 0) continue;

    await prisma.$transaction(async (tx) => {
      for (const a of desalineados) {
        const alineada = inicioPeriodoQueContiene(ancla, toIso(a.fechaEfectiva));
        await tx.ajusteAlquiler.update({
          where: { id: a.id },
          data: { fechaEfectiva: toDate(alineada), periodoDesde: toDate(alineada) },
        });
      }
      // Re-sincroniza la cadena y los alquileres impagos con los periodoDesde ya alineados.
      await recalcularAjustesDesdeInicial(tx, { contratoId: c.id });
    });
    tocados++;
  }

  return { contratos: tocados };
}

/**
 * Elimina un ajuste (para corregir uno cargado por error). Si estaba APLICADO,
 * los alquileres impagos desde su período vuelven al monto vigente computado con
 * los ajustes RESTANTES (encadena los anteriores; si no queda ninguno, al inicial).
 * Los pagados/anulados quedan intactos. Una propuesta pendiente no toca nada.
 */
export async function eliminarAjuste(
  prisma: PrismaClient,
  opts: { ajusteId: string },
): Promise<{ revertidos: number }> {
  return prisma.$transaction(async (tx) => {
    const ajuste = await tx.ajusteAlquiler.findUniqueOrThrow({
      where: { id: opts.ajusteId },
      include: { contrato: { include: { ajustes: true } } },
    });
    const { aplicado, periodoDesde, contratoId } = ajuste;
    const montoInicial = ajuste.contrato.montoAlquilerInicial.toString();
    const restantes = ajuste.contrato.ajustes
      .filter((a) => a.id !== opts.ajusteId)
      .map((a) => ({
        fechaEfectiva: toIso(a.fechaEfectiva),
        montoNuevo: a.montoNuevo.toString(),
        aplicado: a.aplicado,
      }));

    await tx.ajusteAlquiler.delete({ where: { id: opts.ajusteId } });

    if (!aplicado) return { revertidos: 0 };

    const objetivos = await tx.vencimiento.findMany({
      where: {
        contratoId,
        obligacion: { tipo: "ALQUILER" },
        periodoDesde: { gte: periodoDesde },
        estadoPago: { in: ["SIN_PAGOS", "PARCIAL"] }, // pagados/anulados intactos
      },
    });
    for (const v of objetivos) {
      await tx.vencimiento.update({
        where: { id: v.id },
        data: {
          montoEsperado: montoVigente({ montoInicial, ajustes: restantes, fecha: toIso(v.periodoDesde) }),
        },
      });
      await recalcularEstadoPago(tx, v.id);
    }
    return { revertidos: objetivos.length };
  });
}

/** Ajuste manual (libre pacto): el propietario fija el monto; queda como propuesta. */
export async function crearAjusteManual(
  prisma: PrismaClient,
  opts: { contratoId: string; fechaEfectiva: string; montoNuevo: string; notas?: string },
) {
  const contrato = await prisma.contrato.findUniqueOrThrow({
    where: { id: opts.contratoId },
    include: { ajustes: true },
  });

  // Alinear a la grilla de períodos del alquiler (anclada en el inicio del
  // contrato): el ajuste toma el inicio del período que contiene la fecha
  // elegida, igual que los hitos ICL/IPC. Así aplicar/materializar coinciden.
  const efectiva = inicioPeriodoQueContiene(toIso(contrato.fechaInicio), opts.fechaEfectiva);

  const montoAnterior = montoVigente({
    montoInicial: contrato.montoAlquilerInicial.toString(),
    ajustes: contrato.ajustes.map((a) => ({
      fechaEfectiva: toIso(a.fechaEfectiva),
      montoNuevo: a.montoNuevo.toString(),
      aplicado: a.aplicado,
    })),
    fecha: efectiva,
  });

  return prisma.ajusteAlquiler.create({
    data: {
      contratoId: contrato.id,
      fechaEfectiva: toDate(efectiva),
      periodoDesde: toDate(efectiva),
      moneda: contrato.monedaAlquiler,
      indiceUsado: "MANUAL",
      montoAnterior,
      montoNuevo: opts.montoNuevo,
      aplicado: false,
      notas: opts.notas,
    },
  });
}
