// SPEC (integración): última revisión de la casilla, visible en /ingesta.
// "0 mails nuevos" y "nadie está leyendo la casilla" se veían igual: la pantalla
// tiene que decir cuándo se revisó por última vez, cómo salió, y avisar si está
// atrasada (nunca, o hace más de 24 h).
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { ultimaRevisionCasilla } from "@/domain/ingesta-admin";
import { createTestClient, truncateAll } from "../helpers/db";

const prisma = createTestClient();
beforeEach(() => truncateAll(prisma));
afterAll(() => prisma.$disconnect());

const ahora = new Date("2026-06-10T12:00:00Z");
const correr = (inicio: string, datos: object) =>
  prisma.jobRun.create({
    data: { job: "revisar_casilla", inicio: new Date(inicio), fin: new Date(inicio), ...datos },
  });

describe("ultimaRevisionCasilla", () => {
  it("nunca se revisó → null", async () => {
    await prisma.jobRun.create({ data: { job: "otro_job", estado: "OK", fin: ahora } });
    expect(await ultimaRevisionCasilla(prisma, { ahora })).toBeNull();
  });

  it("devuelve la más reciente terminada, con sus métricas", async () => {
    await correr("2026-06-10T10:00:00Z", { estado: "ERROR", error: "viejo" });
    await correr("2026-06-10T11:30:00Z", {
      estado: "OK",
      metricas: { procesados: 1, revision: 2, errores: 0, configurada: true },
    });
    // una corrida colgada (sin fin) no cuenta como revisión
    await prisma.jobRun.create({
      data: { job: "revisar_casilla", inicio: new Date("2026-06-10T11:50:00Z") },
    });
    expect(await ultimaRevisionCasilla(prisma, { ahora })).toEqual({
      fecha: new Date("2026-06-10T11:30:00Z"),
      atrasada: false,
      error: null,
      procesados: 1,
      revision: 2,
      errores: 0,
    });
  });

  it("más de 24 h → atrasada", async () => {
    await correr("2026-06-09T11:00:00Z", { estado: "OK", metricas: { configurada: true } });
    expect((await ultimaRevisionCasilla(prisma, { ahora }))!.atrasada).toBe(true);
  });

  it("informa el error de la corrida fallida", async () => {
    await correr("2026-06-10T11:00:00Z", { estado: "ERROR", error: "Error: login" });
    expect((await ultimaRevisionCasilla(prisma, { ahora }))!.error).toBe("Error: login");
  });

  it("casilla sin configurar no pasa por revisión exitosa", async () => {
    await correr("2026-06-10T11:00:00Z", { estado: "OK", metricas: { configurada: false } });
    expect((await ultimaRevisionCasilla(prisma, { ahora }))!.error).toMatch(/no está configurada/i);
  });
});
