// Advisory locks de Postgres para que los jobs del worker no corran en paralelo
// (ni contra otra instancia). Se usa pg_try_advisory_xact_lock DENTRO de una
// transacción: Prisma maneja un pool y el lock de sesión podría adquirirse y
// liberarse en conexiones distintas; el lock transaccional fija la conexión y
// se libera solo al terminar (commit o rollback).
import { createHash } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";

/** Clave estable de 63 bits a partir del nombre del job. */
function claveDe(nombre: string): bigint {
  const hash = createHash("sha256").update(nombre).digest();
  return hash.readBigInt64BE(0) & 0x7fffffffffffffffn;
}

export interface ResultadoLock<T> {
  ejecutado: boolean;
  resultado?: T;
}

export async function conAdvisoryLock<T>(
  prisma: PrismaClient,
  nombre: string,
  fn: () => Promise<T>,
  opts: { timeoutMs?: number } = {},
): Promise<ResultadoLock<T>> {
  const clave = claveDe(nombre);
  return prisma.$transaction(
    async (tx) => {
      const [{ ok }] = await tx.$queryRaw<[{ ok: boolean }]>`
        SELECT pg_try_advisory_xact_lock(${clave}) AS ok
      `;
      if (!ok) return { ejecutado: false };
      return { ejecutado: true, resultado: await fn() };
    },
    { timeout: opts.timeoutMs ?? 10 * 60_000 },
  );
}
