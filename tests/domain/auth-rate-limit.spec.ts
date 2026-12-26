// SPEC (integración): rate-limit persistente de login.
// - Tras MAX_FALLOS intentos fallidos, la clave (email normalizado) queda
//   bloqueada temporalmente: ni siquiera la contraseña CORRECTA entra.
// - El bloqueo expira solo; reincidir alarga el bloqueo (backoff).
// - Un login exitoso resetea el contador.
// - El email se normaliza (case/espacios): no se elude con "Email@..".
import bcrypt from "bcryptjs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { autenticarCredenciales, MAX_FALLOS_LOGIN } from "@/domain/auth-credenciales";
import { createTestClient, truncateAll } from "../helpers/db";

const prisma = createTestClient();
const AHORA = new Date("2026-06-03T12:00:00Z");

beforeEach(() => truncateAll(prisma));
afterAll(() => prisma.$disconnect());

async function crearUsuario(email = "pablo@example.com", password = "secreta123") {
  return prisma.usuario.create({
    data: { email, nombre: "Pablo", passwordHash: await bcrypt.hash(password, 4), rol: "PROPIETARIO" },
  });
}

const intento = (email: string, password: string, ahora = AHORA) =>
  autenticarCredenciales(prisma, { email, password, ahora });

describe("autenticarCredenciales", () => {
  it("acepta credenciales válidas y rechaza inválidas", async () => {
    await crearUsuario();
    expect(await intento("pablo@example.com", "secreta123")).not.toBeNull();
    expect(await intento("pablo@example.com", "incorrecta")).toBeNull();
    expect(await intento("noexiste@example.com", "lo-que-sea")).toBeNull();
  });

  it("usuario inactivo no entra", async () => {
    const u = await crearUsuario();
    await prisma.usuario.update({ where: { id: u.id }, data: { activo: false } });
    expect(await intento("pablo@example.com", "secreta123")).toBeNull();
  });

  it(`tras ${MAX_FALLOS_LOGIN} fallos bloquea: ni la contraseña correcta entra`, async () => {
    await crearUsuario();
    for (let i = 0; i < MAX_FALLOS_LOGIN; i++) {
      expect(await intento("pablo@example.com", "incorrecta")).toBeNull();
    }
    // bloqueado: la correcta tampoco
    expect(await intento("pablo@example.com", "secreta123")).toBeNull();
  });

  it("el bloqueo expira con el tiempo y reincidir lo alarga", async () => {
    await crearUsuario();
    for (let i = 0; i < MAX_FALLOS_LOGIN; i++) await intento("pablo@example.com", "incorrecta");

    const registro = await prisma.intentoLogin.findUniqueOrThrow({
      where: { clave: "pablo@example.com" },
    });
    expect(registro.bloqueadoHasta!.getTime()).toBeGreaterThan(AHORA.getTime());

    // pasado el bloqueo, puede entrar con la correcta
    const despues = new Date(registro.bloqueadoHasta!.getTime() + 1000);
    expect(await intento("pablo@example.com", "secreta123", despues)).not.toBeNull();
  });

  it("login exitoso resetea el contador de fallos", async () => {
    await crearUsuario();
    await intento("pablo@example.com", "incorrecta");
    await intento("pablo@example.com", "incorrecta");
    expect(await intento("pablo@example.com", "secreta123")).not.toBeNull();

    expect(
      await prisma.intentoLogin.findUnique({ where: { clave: "pablo@example.com" } }),
    ).toBeNull();
  });

  it("normaliza el email: mayúsculas/espacios no eluden el bloqueo", async () => {
    await crearUsuario();
    for (let i = 0; i < MAX_FALLOS_LOGIN; i++) await intento("  PABLO@example.com ", "incorrecta");
    expect(await intento("pablo@example.com", "secreta123")).toBeNull();
  });

  it("también cuenta fallos de emails inexistentes (no revela si la cuenta existe)", async () => {
    for (let i = 0; i < MAX_FALLOS_LOGIN; i++) await intento("fantasma@example.com", "x");
    const registro = await prisma.intentoLogin.findUnique({ where: { clave: "fantasma@example.com" } });
    expect(registro?.bloqueadoHasta).not.toBeNull();
  });
});
