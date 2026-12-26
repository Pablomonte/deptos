// Borra QUIRÚRGICAMENTE el árbol de datos demo del seed ("Depto ejemplo 3B" +
// "Inquilina Ejemplo") sin tocar datos reales, índices, ingestas ni usuarios.
// Uso: npx tsx scripts/limpiar-ejemplos.ts --si
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const ALIAS_DEMO = "Depto ejemplo 3B";
const DNI_INQUILINA_DEMO = "30123456";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

async function main() {
  const inmueble = await prisma.inmueble.findUnique({ where: { alias: ALIAS_DEMO } });
  if (!inmueble) {
    console.log(`No existe el inmueble demo "${ALIAS_DEMO}": nada que limpiar.`);
    return;
  }

  const contratos = await prisma.contrato.findMany({ where: { inmuebleId: inmueble.id } });
  const contratoIds = contratos.map((c) => c.id);
  const vencimientos = await prisma.vencimiento.findMany({
    where: { contratoId: { in: contratoIds } },
    select: { id: true },
  });
  const vencimientoIds = vencimientos.map((v) => v.id);
  const aplicaciones = await prisma.pagoAplicacion.findMany({
    where: { vencimientoId: { in: vencimientoIds } },
    select: { pagoId: true },
  });
  const pagoIds = [...new Set(aplicaciones.map((a) => a.pagoId))];

  console.log(
    `A borrar: 1 inmueble, ${contratoIds.length} contratos, ${vencimientoIds.length} vencimientos, ${pagoIds.length} pagos…`,
  );
  if (!process.argv.includes("--si")) {
    console.log("Simulación. Para ejecutar de verdad: npx tsx scripts/limpiar-ejemplos.ts --si");
    return;
  }

  await prisma.$transaction([
    prisma.alerta.deleteMany({ where: { refTipo: "VENCIMIENTO", refId: { in: vencimientoIds } } }),
    prisma.emailIngesta.updateMany({
      where: { vencimientoId: { in: vencimientoIds } },
      data: { vencimientoId: null, archivoId: null },
    }),
    prisma.archivo.deleteMany({
      where: {
        OR: [
          { vencimientoId: { in: vencimientoIds } },
          { pagoId: { in: pagoIds } },
          { contratoId: { in: contratoIds } },
        ],
      },
    }),
    prisma.pago.deleteMany({ where: { id: { in: pagoIds } } }), // cascade → aplicaciones
    prisma.vencimiento.deleteMany({ where: { id: { in: vencimientoIds } } }),
    prisma.ajusteAlquiler.deleteMany({ where: { contratoId: { in: contratoIds } } }),
    prisma.obligacionRecurrente.deleteMany({ where: { contratoId: { in: contratoIds } } }),
    prisma.contratoInquilino.deleteMany({ where: { contratoId: { in: contratoIds } } }),
    prisma.contrato.deleteMany({ where: { id: { in: contratoIds } } }),
    prisma.cuentaServicio.deleteMany({ where: { inmuebleId: inmueble.id } }),
    prisma.inmueble.delete({ where: { id: inmueble.id } }),
  ]);

  // La inquilina demo, solo si quedó sin contratos
  const inquilina = await prisma.inquilino.findFirst({ where: { dni: DNI_INQUILINA_DEMO } });
  if (inquilina) {
    const usos = await prisma.contratoInquilino.count({ where: { inquilinoId: inquilina.id } });
    if (usos === 0) {
      await prisma.inquilino.delete({ where: { id: inquilina.id } });
      console.log("Inquilina demo borrada.");
    }
  }

  console.log("Limpieza OK. Datos reales, índices, ingestas y usuarios intactos.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
