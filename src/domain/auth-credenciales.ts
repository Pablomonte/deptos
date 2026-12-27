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

const MIN_PASSWORD = 10;
const PASSWORD_DE_EJEMPLO = "cambiame123"; // default del seed: pública en el repo

function validarPasswordNueva(password: string): void {
  if (password === PASSWORD_DE_EJEMPLO) {
    throw new Error("Esa es la contraseña de ejemplo, que es pública: elegí otra");
  }
  if (password.length < MIN_PASSWORD) {
    throw new Error(`La contraseña nueva debe tener al menos ${MIN_PASSWORD} caracteres`);
  }
  if (Buffer.byteLength(password) > 72) {
    throw new Error("La contraseña nueva es demasiado larga"); // bcrypt ignora el resto
  }
}

/**
 * Cambia el email y/o la contraseña del propio usuario. Exige la contraseña
 * actual (con el rate-limit del login) y valida todo antes de escribir.
 */
export async function cambiarCredenciales(
  prisma: PrismaClient,
  input: { emailActual: string; passwordActual: string; emailNuevo: string; passwordNueva?: string },
): Promise<void> {
  const email = normalizarEmail(input.emailNuevo);
  const cambiaEmail = email !== normalizarEmail(input.emailActual);
  if (!cambiaEmail && !input.passwordNueva) throw new Error("No hay nada para cambiar");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("El email no es válido");
  if (input.passwordNueva) validarPasswordNueva(input.passwordNueva);

  const usuario = await autenticarCredenciales(prisma, {
    email: input.emailActual,
    password: input.passwordActual,
  });
  if (!usuario) {
    throw new Error("La contraseña actual no es correcta (tras varios intentos se bloquea un rato)");
  }
  if (cambiaEmail && (await prisma.usuario.findUnique({ where: { email } }))) {
    throw new Error("Ese email ya está en uso");
  }

  await prisma.usuario.update({
    where: { id: usuario.id },
    data: {
      email,
      ...(input.passwordNueva ? { passwordHash: await bcrypt.hash(input.passwordNueva, 12) } : {}),
    },
  });
}
