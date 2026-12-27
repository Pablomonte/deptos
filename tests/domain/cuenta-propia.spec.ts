// SPEC (integración): "Mi cuenta" — cambiar el email y/o la contraseña propios.
// - Exige la contraseña ACTUAL, con el mismo rate-limit que el login.
// - Contraseña nueva: mínimo 10 caracteres, hasta 72 bytes (límite de bcrypt:
//   el resto se ignoraría en silencio), y nunca la de ejemplo del repo público.
// - Email normalizado y único. Si algo no valida, no cambia NADA.
import bcrypt from "bcryptjs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { autenticarCredenciales, cambiarCredenciales, MAX_FALLOS_LOGIN } from "@/domain/auth-credenciales";
import { createTestClient, truncateAll } from "../helpers/db";

const prisma = createTestClient();
const ACTUAL = "clave-actual-1";
const NUEVA = "clave-nueva-22";

beforeEach(async () => {
  await truncateAll(prisma);
  for (const email of ["yo@example.com", "otra@example.com"]) {
    await prisma.usuario.create({
      data: { email, nombre: "X", passwordHash: await bcrypt.hash(ACTUAL, 4), rol: "PROPIETARIO" },
    });
  }
});
afterAll(() => prisma.$disconnect());

const cambiar = (datos: Partial<Parameters<typeof cambiarCredenciales>[1]>) =>
  cambiarCredenciales(prisma, {
    emailActual: "yo@example.com",
    passwordActual: ACTUAL,
    emailNuevo: "yo@example.com",
    ...datos,
  });
const entra = async (email: string, password: string) =>
  (await autenticarCredenciales(prisma, { email, password })) !== null;

describe("cambiarCredenciales", () => {
  it("cambia la contraseña: entra la nueva y no la vieja", async () => {
    await cambiar({ passwordNueva: NUEVA });
    expect(await entra("yo@example.com", NUEVA)).toBe(true);
    expect(await entra("yo@example.com", ACTUAL)).toBe(false);
    expect(await entra("otra@example.com", ACTUAL)).toBe(true); // solo la propia
  });

  it("cambia el email (normalizado) y conserva la contraseña", async () => {
    await cambiar({ emailNuevo: "  Nuevo@Example.com " });
    expect(await entra("nuevo@example.com", ACTUAL)).toBe(true);
    expect(await entra("yo@example.com", ACTUAL)).toBe(false);
  });

  it("contraseña actual incorrecta → rechaza, no cambia nada", async () => {
    await expect(cambiar({ passwordActual: "otra-cosa", passwordNueva: NUEVA })).rejects.toThrow(/actual/i);
    expect(await entra("yo@example.com", ACTUAL)).toBe(true);
  });

  it("los intentos fallidos cuentan para el bloqueo del login", async () => {
    for (let i = 0; i < MAX_FALLOS_LOGIN; i++) {
      await expect(cambiar({ passwordActual: "mala", passwordNueva: NUEVA })).rejects.toThrow();
    }
    await expect(cambiar({ passwordNueva: NUEVA })).rejects.toThrow(/actual/i);
  });

  it.each([
    ["corta", "corta-123", /10 caracteres/],
    ["la de ejemplo", "cambiame123", /ejemplo/],
    ["más de 72 bytes", "ñ".repeat(37), /larga/],
  ])("rechaza contraseña nueva: %s", async (_n, passwordNueva, error) => {
    await expect(cambiar({ emailNuevo: "nuevo@example.com", passwordNueva })).rejects.toThrow(error);
    expect(await entra("yo@example.com", ACTUAL)).toBe(true); // tampoco cambió el email
  });

  it("rechaza un email inválido o de otro usuario", async () => {
    await expect(cambiar({ emailNuevo: "no-es-email" })).rejects.toThrow(/email/i);
    await expect(cambiar({ emailNuevo: "OTRA@example.com" })).rejects.toThrow(/en uso/i);
  });

  it("sin cambios → avisa", async () => {
    await expect(cambiar({})).rejects.toThrow(/nada para cambiar/i);
  });
});
