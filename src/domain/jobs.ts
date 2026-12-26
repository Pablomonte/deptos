// Envoltorio estándar de jobs del worker: advisory lock + registro en JobRun.
import type { PrismaClient } from "@/generated/prisma/client";
import { conAdvisoryLock } from "@/lib/locks";

export async function correrJob<T>(
  prisma: PrismaClient,
  nombre: string,
  fn: () => Promise<T>,
): Promise<{ ejecutado: boolean; resultado?: T }> {
  return conAdvisoryLock(prisma, nombre, async () => {
    const run = await prisma.jobRun.create({ data: { job: nombre } });
    try {
      const resultado = await fn();
      await prisma.jobRun.update({
        where: { id: run.id },
        data: {
          estado: "OK",
          fin: new Date(),
          metricas: JSON.parse(JSON.stringify(resultado ?? null)),
        },
      });
      return resultado;
    } catch (error) {
      await prisma.jobRun.update({
        where: { id: run.id },
        data: { estado: "ERROR", fin: new Date(), error: String(error) },
      });
      throw error;
    }
  });
}
