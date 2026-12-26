// Autenticación por credenciales con rate-limit persistente.
// Extraída de auth.ts para poder testearla sin NextAuth.
import bcrypt from "bcryptjs";
import type { PrismaClient, Usuario } from "@/generated/prisma/client";

export const MAX_FALLOS_LOGIN = 5;
const BLOQUEO_BASE_MS = 15 * 60_000; // 15 min; reincidir duplica

export const normalizarEmail = (email: string): string => email.trim().toLowerCase();

/**
 * Devuelve el usuario si las credenciales son válidas y la clave no está
 * bloqueada; null en cualquier otro caso (sin revelar el motivo).
 * También cuenta fallos de emails inexistentes: no filtra qué cuentas existen.
 */
export async function autenticarCredenciales(
  prisma: PrismaClient,
  input: { email: string; password: string; ahora?: Date },
): Promise<Usuario | null> {
  const ahora = input.ahora ?? new Date();
  const clave = normalizarEmail(input.email);
  if (!clave || !input.password) return null;

  const intento = await prisma.intentoLogin.findUnique({ where: { clave } });
  if (intento?.bloqueadoHasta && intento.bloqueadoHasta > ahora) return null;

  const usuario = await prisma.usuario.findUnique({ where: { email: clave } });
  const ok =
    usuario !== null &&
    usuario.activo &&
    (await bcrypt.compare(input.password, usuario.passwordHash));

  if (ok) {
    if (intento) await prisma.intentoLogin.delete({ where: { clave } }).catch(() => {});
    return usuario;
  }

  // Fallo: contar y bloquear al llegar al umbral; reincidencias alargan el bloqueo.
  const fallidos = (intento?.fallidos ?? 0) + 1;
  const bloquea = fallidos >= MAX_FALLOS_LOGIN && fallidos % MAX_FALLOS_LOGIN === 0;
  const factor = 2 ** Math.max(0, Math.floor(fallidos / MAX_FALLOS_LOGIN) - 1);
  const bloqueadoHasta = bloquea
    ? new Date(ahora.getTime() + BLOQUEO_BASE_MS * factor)
    : (intento?.bloqueadoHasta ?? null);

  await prisma.intentoLogin.upsert({
    where: { clave },
    update: { fallidos, bloqueadoHasta },
    create: { clave, fallidos, bloqueadoHasta },
  });
  return null;
}
