// Seed mínimo de desarrollo. Idempotente (upserts).
// Usuario inicial: email/clave desde SEED_USER_EMAIL / SEED_USER_PASSWORD (defaults de dev).
// Los DATOS DEMO (inmueble/contrato/obligaciones de ejemplo) solo se crean con SEED_DEMO=1:
// una instancia con datos reales nunca debe recrearlos por accidente.
import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

async function main() {
  // --- Usuario propietario ---
  const email = process.env.SEED_USER_EMAIL ?? "propietario@example.com";
  const password = process.env.SEED_USER_PASSWORD ?? "cambiame123";
  // Con usuarios ya cargados no se recrea el de ejemplo (su contraseña es pública),
  // p. ej. si el propietario cambió su email. Para sumar otro: SEED_USER_EMAIL.
  if (process.env.SEED_USER_EMAIL || (await prisma.usuario.count()) === 0) {
    await prisma.usuario.upsert({
      where: { email },
      update: {},
      create: {
        email,
        nombre: "Propietario",
        passwordHash: await bcrypt.hash(password, 12),
        rol: "PROPIETARIO",
      },
    });
  }

  if (process.env.SEED_DEMO !== "1") {
    console.log("Seed OK (solo usuario). Datos demo: correr con SEED_DEMO=1.");
    return;
  }

  // --- Inmueble de ejemplo con cuentas de servicio (SOLO demo) ---
  const inmueble = await prisma.inmueble.upsert({
    where: { alias: "Depto ejemplo 3B" },
    update: {},
    create: {
      alias: "Depto ejemplo 3B",
      direccion: "Av. Siempreviva 742 3°B",
      localidad: "CABA",
      provincia: "CABA",
      tipo: "DEPARTAMENTO",
      partidaInmobiliaria: "123456-7",
    },
  });

  const cuenta = (proveedor: "AYSA" | "EDENOR" | "ABL_AGIP" | "EXPENSAS", identificador: string, nombreProveedor?: string) =>
    prisma.cuentaServicio.upsert({
      where: {
        inmuebleId_proveedor_identificador: {
          inmuebleId: inmueble.id,
          proveedor,
          identificador,
        },
      },
      update: {},
      create: { inmuebleId: inmueble.id, proveedor, identificador, nombreProveedor },
    });

  const [ctaAysa, ctaEdenor, ctaAbl, ctaExpensas] = await Promise.all([
    cuenta("AYSA", "0001-000111-222"),
    cuenta("EDENOR", "30-1234567-8"),
    cuenta("ABL_AGIP", "123456-7"),
    cuenta("EXPENSAS", "UF-3B", "Administración Consorcio Siempreviva"),
  ]);

  // --- Inquilino + contrato vigente ---
  let inquilino = await prisma.inquilino.findFirst({ where: { dni: "30123456" } });
  inquilino ??= await prisma.inquilino.create({
    data: {
      tipo: "PERSONA",
      nombre: "Inquilina Ejemplo",
      dni: "30123456",
      email: "inquilina@example.com",
      telefono: "+54 9 11 5555-5555",
    },
  });

  let contrato = await prisma.contrato.findFirst({
    where: { inmuebleId: inmueble.id, estado: "VIGENTE" },
  });
  contrato ??= await prisma.contrato.create({
    data: {
      inmuebleId: inmueble.id,
      fechaFirma: new Date("2026-03-15"),
      fechaInicio: new Date("2026-04-01"),
      fechaFin: new Date("2028-03-31"),
      destino: "VIVIENDA",
      regimenNormativo: "POST_DNU_70_2023",
      monedaAlquiler: "ARS",
      montoAlquilerInicial: "650000.00",
      diaVencimientoAlquiler: 10,
      periodicidadAjusteMeses: 3,
      fechaBaseAjuste: new Date("2026-04-01"),
      indicePactado: "ICL",
      depositoGarantia: "650000.00",
      depositoMoneda: "ARS",
      estado: "VIGENTE",
      inquilinos: { create: { inquilinoId: inquilino.id, rol: "TITULAR" } },
    },
  });

  // --- Obligaciones (incluye ABL dividido y expensas con liquidación) ---
  const existentes = await prisma.obligacionRecurrente.count({ where: { contratoId: contrato.id } });
  if (existentes === 0) {
    await prisma.obligacionRecurrente.createMany({
      data: [
        {
          contratoId: contrato.id,
          tipo: "ALQUILER",
          pagadorOperativo: "INQUILINO",
          aCargoDe: "INQUILINO",
          requiereComprobante: false,
          montoTipo: "FIJO",
          moneda: "ARS",
          periodicidad: "MENSUAL",
          diaVencimiento: 10,
          diasAlertaPrevia: 5,
        },
        {
          contratoId: contrato.id,
          cuentaServicioId: ctaAysa.id,
          tipo: "AYSA",
          pagadorOperativo: "INQUILINO",
          aCargoDe: "INQUILINO",
          requiereComprobante: true,
          montoTipo: "VARIABLE",
          moneda: "ARS",
          periodicidad: "BIMESTRAL",
          diaVencimiento: 15,
          diasAlertaPrevia: 5,
        },
        {
          contratoId: contrato.id,
          cuentaServicioId: ctaEdenor.id,
          tipo: "EDENOR",
          pagadorOperativo: "INQUILINO",
          aCargoDe: "INQUILINO",
          requiereComprobante: true,
          montoTipo: "VARIABLE",
          moneda: "ARS",
          periodicidad: "MENSUAL",
          diaVencimiento: 20,
          diasAlertaPrevia: 5,
        },
        // ABL dividido: dos obligaciones sobre la MISMA cuenta AGIP
        {
          contratoId: contrato.id,
          cuentaServicioId: ctaAbl.id,
          tipo: "IMPUESTO_INMOBILIARIO",
          descripcion: "Porción impuesto inmobiliario (propietario)",
          pagadorOperativo: "PROPIETARIO",
          aCargoDe: "PROPIETARIO",
          requiereComprobante: false,
          montoTipo: "VARIABLE",
          moneda: "ARS",
          periodicidad: "BIMESTRAL",
          diaVencimiento: 12,
          diasAlertaPrevia: 5,
        },
        {
          contratoId: contrato.id,
          cuentaServicioId: ctaAbl.id,
          tipo: "ABL",
          descripcion: "Porción tasa ABL (inquilino)",
          pagadorOperativo: "INQUILINO",
          aCargoDe: "INQUILINO",
          requiereComprobante: true,
          montoTipo: "VARIABLE",
          moneda: "ARS",
          periodicidad: "BIMESTRAL",
          diaVencimiento: 12,
          diasAlertaPrevia: 5,
        },
        // Expensas: paga el propietario, las soporta el inquilino → se liquidan
        {
          contratoId: contrato.id,
          cuentaServicioId: ctaExpensas.id,
          tipo: "EXPENSAS",
          pagadorOperativo: "PROPIETARIO",
          aCargoDe: "INQUILINO",
          requiereComprobante: false,
          montoTipo: "VARIABLE",
          moneda: "ARS",
          periodicidad: "MENSUAL",
          diaVencimiento: 10,
          diasAlertaPrevia: 5,
        },
      ],
    });
  }

  console.log("Seed OK:", {
    inmueble: inmueble.alias,
    contrato: contrato.id,
    obligaciones: await prisma.obligacionRecurrente.count({ where: { contratoId: contrato.id } }),
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
