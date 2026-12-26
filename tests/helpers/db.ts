import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { testDbUrl } from "../db-url";

export function createTestClient(): PrismaClient {
  const adapter = new PrismaPg({ connectionString: testDbUrl() });
  return new PrismaClient({ adapter });
}

/** Limpia todas las tablas de dominio entre tests (orden irrelevante por CASCADE). */
export async function truncateAll(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "PagoAplicacion", "Pago", "Archivo", "Alerta", "Vencimiento",
      "AjusteAlquiler", "ObligacionRecurrente", "ContratoInquilino",
      "Contrato", "CuentaServicio", "Inquilino", "Inmueble",
      "ValorIndice", "JobRun", "Usuario", "EmailIngesta", "IntentoLogin"
    CASCADE
  `);
}
