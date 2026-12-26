// Agenda del worker tolerante a suspensiones: en vez de confiar en que el cron
// dispare a la hora exacta, se compara el turno actual de cada tarea con el
// último que se corrió. Si la compu durmió, el turno cambió y se recupera.

export type Tarea = "diario" | "casilla" | "alertas";
export type Turnos = Record<Tarea, number>;

const MINUTO = 60_000;
const DIA = 24 * 60 * MINUTO;
// Las 07:00 de Argentina (UTC-3, sin horario de verano) son las 10:00 UTC.
const INICIO_DIARIO = 10 * 60 * MINUTO;

export function turnosDe(ahora: Date): Turnos {
  const t = ahora.getTime();
  return {
    diario: Math.floor((t - INICIO_DIARIO) / DIA),
    casilla: Math.floor(t / (30 * MINUTO)),
    alertas: Math.floor(t / (15 * MINUTO)),
  };
}

/** Tareas cuyo turno cambió, en el orden en que deben correr. */
export function tareasPendientes(ultimos: Turnos, actuales: Turnos): Tarea[] {
  return (["diario", "casilla", "alertas"] as const).filter((t) => actuales[t] !== ultimos[t]);
}
