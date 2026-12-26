// SPEC (integración): sincronización de índices ICL/IPC.
// - La fuente se INYECTA (los fetchers reales de BCRA/datos.gob.ar van aparte).
// - Sincronización incremental: pide desde el día siguiente al último valor local.
// - Idempotente: re-sincronizar los mismos datos no duplica (UNIQUE indice+fecha).
// - valorIndiceA(fecha): el valor más reciente con fecha <= la pedida
//   (el ICL del día puede no estar publicado aún; el IPC es mensual).
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sincronizarIndices, valorIndiceA, type FuenteIndices } from "@/domain/indices";
import { createTestClient, truncateAll } from "../helpers/db";

const prisma = createTestClient();

beforeEach(() => truncateAll(prisma));
afterAll(() => prisma.$disconnect());

const fuenteFake = (
  icl: { fecha: string; valor: string }[],
  ipc: { fecha: string; valor: string }[] = [],
): FuenteIndices => ({
  icl: vi.fn().mockResolvedValue(icl),
  ipc: vi.fn().mockResolvedValue(ipc),
});

describe("sincronizarIndices", () => {
  it("inserta los valores de ambos índices", async () => {
    const fuente = fuenteFake(
      [
        { fecha: "2026-06-01", valor: "33.27" },
        { fecha: "2026-06-02", valor: "33.31" },
      ],
      [{ fecha: "2026-04-01", valor: "11363.0904" }],
    );

    const res = await sincronizarIndices(prisma, fuente, { hoy: "2026-06-03" });
    expect(res.insertados).toBe(3);
    expect(await prisma.valorIndice.count({ where: { indice: "ICL" } })).toBe(2);
    expect(await prisma.valorIndice.count({ where: { indice: "IPC" } })).toBe(1);
  });

  it("es idempotente", async () => {
    const datos = [{ fecha: "2026-06-01", valor: "33.27" }];
    await sincronizarIndices(prisma, fuenteFake(datos), { hoy: "2026-06-03" });
    const res = await sincronizarIndices(prisma, fuenteFake(datos), { hoy: "2026-06-03" });
    expect(res.insertados).toBe(0);
    expect(await prisma.valorIndice.count()).toBe(1);
  });

  it("pide incremental: desde el día siguiente al último valor local", async () => {
    await prisma.valorIndice.create({
      data: { indice: "ICL", fecha: new Date("2026-05-31"), valor: "33.20" },
    });

    const fuente = fuenteFake([]);
    await sincronizarIndices(prisma, fuente, { hoy: "2026-06-03" });

    expect(fuente.icl).toHaveBeenCalledWith("2026-06-01", "2026-06-03");
  });
});

describe("valorIndiceA", () => {
  it("devuelve el valor más reciente <= fecha", async () => {
    await prisma.valorIndice.createMany({
      data: [
        { indice: "ICL", fecha: new Date("2026-06-01"), valor: "33.27" },
        { indice: "ICL", fecha: new Date("2026-06-02"), valor: "33.31" },
      ],
    });

    expect((await valorIndiceA(prisma, "ICL", "2026-06-02"))?.valor.toString()).toBe("33.31");
    // pido el 06-04 (sin dato): devuelve el último publicado
    expect((await valorIndiceA(prisma, "ICL", "2026-06-04"))?.valor.toString()).toBe("33.31");
    // antes del primer dato → null
    expect(await valorIndiceA(prisma, "ICL", "2026-05-31")).toBeNull();
  });
});
