// Generación de períodos y fechas de vencimiento.
// El dominio trabaja con ISO date strings (YYYY-MM-DD) — sin Date ni TZ:
// la conversión a Date ocurre solo en el borde (Prisma @db.Date).

export type Periodicidad = "MENSUAL" | "BIMESTRAL" | "TRIMESTRAL" | "SEMESTRAL" | "ANUAL";

export const MESES_POR_PERIODICIDAD: Record<Periodicidad, number> = {
  MENSUAL: 1,
  BIMESTRAL: 2,
  TRIMESTRAL: 3,
  SEMESTRAL: 6,
  ANUAL: 12,
};

/** Horizonte de materialización por periodicidad (plan: mensual corto, anual 13 meses). */
export const HORIZONTE_MESES_DEFAULT: Record<Periodicidad, number> = {
  MENSUAL: 3,
  BIMESTRAL: 4,
  TRIMESTRAL: 6,
  SEMESTRAL: 8,
  ANUAL: 13,
};

export interface Periodo {
  desde: string;
  hasta: string;
  label: string;
}

interface Ymd {
  y: number;
  m: number; // 1-12
  d: number;
}

function parse(iso: string): Ymd {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) throw new Error(`Fecha inválida (se espera YYYY-MM-DD): ${iso}`);
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

function format({ y, m, d }: Ymd): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function diasDelMes(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Suma meses clampando el día al largo del mes destino (31-ene + 1 = 28/29-feb). */
export function addMonths(iso: string, n: number): string {
  const { y, m, d } = parse(iso);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return format({ y: ny, m: nm, d: Math.min(d, diasDelMes(ny, nm)) });
}

function diaAnterior(iso: string): string {
  const { y, m, d } = parse(iso);
  if (d > 1) return format({ y, m, d: d - 1 });
  const pm = m === 1 ? 12 : m - 1;
  const py = m === 1 ? y - 1 : y;
  return format({ y: py, m: pm, d: diasDelMes(py, pm) });
}

function labelDe(desde: string, meses: number): string {
  const ini = parse(desde);
  const finIso = addMonths(desde, meses - 1);
  const fin = parse(finIso);
  const mm = (n: number) => String(n).padStart(2, "0");

  if (meses === 1) return `${ini.y}-${mm(ini.m)}`;
  if (meses === 12 && ini.m === 1) return `${ini.y}`;
  if (ini.y === fin.y) return `${ini.y}-${mm(ini.m)}/${mm(fin.m)}`;
  return `${ini.y}-${mm(ini.m)}/${fin.y}-${mm(fin.m)}`;
}

/**
 * Genera los períodos de una obligación, alineados al ancla
 * (vigenciaDesde / inicio de contrato), dentro de [desde?, hasta].
 * Un período entra si toca el rango: se incluye el que contiene a `desde`.
 */
export function generarPeriodos(opts: {
  periodicidad: Periodicidad;
  ancla: string;
  hasta: string;
  desde?: string;
}): Periodo[] {
  const meses = MESES_POR_PERIODICIDAD[opts.periodicidad];
  const periodos: Periodo[] = [];

  for (let k = 0; ; k++) {
    const desde = addMonths(opts.ancla, k * meses);
    if (desde > opts.hasta) break;
    const hasta = diaAnterior(addMonths(opts.ancla, (k + 1) * meses));
    if (opts.desde && hasta < opts.desde) continue; // período ya pasado
    periodos.push({ desde, hasta, label: labelDe(desde, meses) });
  }
  return periodos;
}

/**
 * ¿El MES de `fecha` cae dentro del período? Se compara por mes y no por día
 * porque el vencimiento de un período se ubica en su mes de inicio
 * (fechaVencimientoDelPeriodo), aunque el contrato arranque a mitad de mes.
 */
export function periodoAbarcaMes(
  periodoDesde: string,
  periodicidad: Periodicidad,
  fecha: string,
): boolean {
  const ini = parse(periodoDesde);
  const f = parse(fecha);
  const distancia = f.y * 12 + f.m - (ini.y * 12 + ini.m);
  return distancia >= 0 && distancia < MESES_POR_PERIODICIDAD[periodicidad];
}

/** Fecha de vencimiento: día indicado dentro del mes de inicio del período, clampado. */
export function fechaVencimientoDelPeriodo(periodoDesde: string, dia: number): string {
  const { y, m } = parse(periodoDesde);
  return format({ y, m, d: Math.min(dia, diasDelMes(y, m)) });
}
