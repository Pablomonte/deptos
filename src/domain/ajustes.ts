// Ajuste de alquiler — libre pacto post DNU 70/2023: todo configurable.
// El cálculo puede ser automático (ICL/IPC desde ValorIndice), pero la
// APLICACIÓN siempre requiere confirmación humana (aplicado=true).
import { Decimal } from "./decimal";
import { addMonths } from "./periodos";

/** Hitos de ajuste: cada `periodicidadMeses` desde la base (la base no es hito). */
export function hitosDeAjuste(opts: {
  fechaBase: string;
  periodicidadMeses: number | null | undefined;
  hasta: string;
}): string[] {
  if (!opts.periodicidadMeses || opts.periodicidadMeses <= 0) return [];
  const hitos: string[] = [];
  for (let k = 1; ; k++) {
    const hito = addMonths(opts.fechaBase, k * opts.periodicidadMeses);
    if (hito > opts.hasta) break;
    hitos.push(hito);
  }
  return hitos;
}

/** coeficiente = valor(hito) / valor(base), Decimal(20,8) half-up. (ICL) */
export function calcularCoeficiente(valorBase: string | Decimal, valorHito: string | Decimal): string {
  const base = new Decimal(valorBase);
  if (base.lte(0)) throw new Error(`Valor base de índice inválido: ${valorBase}`);
  return new Decimal(valorHito).div(base).toFixed(8, Decimal.ROUND_HALF_UP);
}

/**
 * IPC por SUMA de variaciones mensuales (convención del contrato): se suman las
 * variaciones mes a mes de los últimos `meses` IPC mensuales publicados y el
 * coeficiente es 1 + Σvariaciones. (Distinto de la inflación acumulada/compuesta.)
 *
 * `nivelesAsc` son niveles del índice mensuales ORDENADOS asc por fecha; hacen
 * falta `meses`+1 niveles para derivar `meses` variaciones. Devuelve el
 * multiplicador Decimal(8) half-up, o null si no hay meses suficientes.
 */
export function coeficienteIpcSuma(opts: { nivelesAsc: (string | Decimal)[]; meses: number }): string | null {
  const { nivelesAsc, meses } = opts;
  if (meses <= 0 || nivelesAsc.length < meses + 1) return null;
  const ult = nivelesAsc.slice(-(meses + 1)).map((v) => new Decimal(v));
  if (ult.some((v) => v.lte(0))) return null; // niveles inválidos

  let suma = new Decimal(0);
  for (let i = 1; i < ult.length; i++) {
    suma = suma.plus(ult[i].div(ult[i - 1]).minus(1)); // variación mensual
  }
  return suma.plus(1).toFixed(8, Decimal.ROUND_HALF_UP);
}

/** montoNuevo = montoAnterior × coeficiente, redondeado a centavos half-up. */
export function montoAjustado(montoAnterior: string | Decimal, coeficiente: string | Decimal): string {
  return new Decimal(montoAnterior).mul(coeficiente).toFixed(2, Decimal.ROUND_HALF_UP);
}

/**
 * Inicio del período mensual (grilla anclada en `ancla`, el inicio del contrato)
 * que CONTIENE a `fecha`. Alinea un ajuste manual a la misma grilla que los
 * vencimientos de alquiler y los hitos ICL/IPC, para que `aplicarAjuste`
 * (compara periodoDesde) y la materialización (compara fechaEfectiva) coincidan.
 */
export function inicioPeriodoQueContiene(ancla: string, fecha: string): string {
  if (fecha <= ancla) return ancla;
  let k = 0;
  while (addMonths(ancla, k + 1) <= fecha) k++;
  return addMonths(ancla, k);
}

export interface AjusteAplicable {
  fechaEfectiva: string; // YYYY-MM-DD
  montoNuevo: string | Decimal;
  aplicado: boolean;
}

/** Monto vigente a una fecha: encadena SOLO ajustes confirmados (aplicado=true). */
export function montoVigente(opts: {
  montoInicial: string | Decimal;
  ajustes: AjusteAplicable[];
  fecha: string; // YYYY-MM-DD
}): string {
  const aplicables = opts.ajustes
    .filter((a) => a.aplicado && a.fechaEfectiva <= opts.fecha)
    .sort((a, b) => a.fechaEfectiva.localeCompare(b.fechaEfectiva));

  const ultimo = aplicables.at(-1);
  const monto = ultimo ? ultimo.montoNuevo : opts.montoInicial;
  return new Decimal(monto).toFixed(2, Decimal.ROUND_HALF_UP);
}
