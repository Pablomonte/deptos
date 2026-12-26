// SPEC (pura): agenda del worker tolerante a suspensiones.
// node-cron descarta una ejecución si el temporizador se dispara a destiempo
// (compu suspendida). Por eso el worker mira cada minuto en qué "turno" está
// cada tarea y corre las que cambiaron de turno desde la última vez:
// - casilla: turnos de 30 min; alertas: turnos de 15 min.
// - diario: cambia a las 07:00 de Argentina.
// Al despertar corre UNA vez lo pendiente, sin repetir los turnos dormidos.
import { describe, expect, it } from "vitest";
import { tareasPendientes, turnosDe } from "@/domain/agenda";

const ar = (hora: string, dia = "2026-12-26") => new Date(`${dia}T${hora}-03:00`);
const pendientes = (antes: Date, ahora: Date) => tareasPendientes(turnosDe(antes), turnosDe(ahora));

describe("agenda del worker", () => {
  it("dentro del mismo turno no hay nada que correr", () => {
    expect(pendientes(ar("19:01:00"), ar("19:14:59"))).toEqual([]);
  });

  it("alertas cada 15 min y casilla cada 30", () => {
    expect(pendientes(ar("19:14:00"), ar("19:15:00"))).toEqual(["alertas"]);
    expect(pendientes(ar("19:29:00"), ar("19:30:00"))).toEqual(["casilla", "alertas"]);
  });

  it("caso real: despierta 19:34 y recupera el turno de las 19:30", () => {
    expect(pendientes(ar("19:20:00"), ar("19:34:12"))).toEqual(["casilla", "alertas"]);
  });

  it("el ciclo diario entra a las 07:00 de Argentina, primero", () => {
    expect(pendientes(ar("06:59:00"), ar("07:00:00"))).toEqual(["diario", "casilla", "alertas"]);
    expect(pendientes(ar("07:01:00"), ar("23:59:00"))).not.toContain("diario");
    expect(pendientes(ar("23:59:00"), ar("06:59:00", "2026-12-27"))).not.toContain("diario");
  });

  it("durmió toda la noche: al despertar a las 10 corre el ciclo del día", () => {
    expect(pendientes(ar("22:00:00"), ar("10:07:00", "2026-12-27"))).toContain("diario");
  });

  it("durmió varios días: una sola vez cada tarea", () => {
    expect(pendientes(ar("10:00:00", "2026-12-20"), ar("10:07:00"))).toEqual([
      "diario", "casilla", "alertas",
    ]);
  });
});
