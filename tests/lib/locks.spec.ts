// SPEC (integración): advisory locks de Postgres para el worker.
// - Dos corridas concurrentes del mismo job: la segunda se saltea (no espera).
// - El lock se libera al terminar, incluso si la función lanza.
import { afterAll, describe, expect, it } from "vitest";
import { conAdvisoryLock } from "@/lib/locks";
import { createTestClient } from "../helpers/db";

const prisma = createTestClient();
const prisma2 = createTestClient(); // segunda conexión: el lock es por sesión

afterAll(async () => {
  await prisma.$disconnect();
  await prisma2.$disconnect();
});

describe("conAdvisoryLock", () => {
  it("ejecuta la función y devuelve su resultado", async () => {
    const res = await conAdvisoryLock(prisma, "test_job", async () => 42);
    expect(res).toEqual({ ejecutado: true, resultado: 42 });
  });

  it("una corrida concurrente del mismo job se saltea", async () => {
    let liberar!: () => void;
    const bloqueo = new Promise<void>((r) => (liberar = r));

    const primera = conAdvisoryLock(prisma, "test_job", async () => {
      await bloqueo;
      return "primera";
    });
    // darle tiempo a adquirir el lock
    await new Promise((r) => setTimeout(r, 100));

    const segunda = await conAdvisoryLock(prisma2, "test_job", async () => "segunda");
    expect(segunda.ejecutado).toBe(false);

    liberar();
    expect((await primera).resultado).toBe("primera");
  });

  it("jobs distintos no se bloquean entre sí", async () => {
    let liberar!: () => void;
    const bloqueo = new Promise<void>((r) => (liberar = r));

    const a = conAdvisoryLock(prisma, "job_a", async () => {
      await bloqueo;
      return "a";
    });
    await new Promise((r) => setTimeout(r, 100));

    const b = await conAdvisoryLock(prisma2, "job_b", async () => "b");
    expect(b.ejecutado).toBe(true);

    liberar();
    await a;
  });

  it("libera el lock aunque la función lance", async () => {
    await expect(
      conAdvisoryLock(prisma, "test_job", async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");

    // si no se liberó, esto se saltearía
    const otra = await conAdvisoryLock(prisma2, "test_job", async () => "ok");
    expect(otra.ejecutado).toBe(true);
  });
});
