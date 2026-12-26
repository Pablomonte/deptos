// Worker de tareas programadas. Correr con: npm run worker (o worker:once).
// Cada job corre bajo advisory lock (otra instancia concurrente se saltea)
// y queda registrado en JobRun.
import "dotenv/config";
import cron from "node-cron";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { tareasPendientes, turnosDe, type Tarea } from "../src/domain/agenda";
import { generarAlertas, procesarAlertas } from "../src/domain/alertas";
import { proponerAjustes } from "../src/domain/ajustes-flujo";
import { sincronizarIndices } from "../src/domain/indices";
import { correrJob } from "../src/domain/jobs";
import { materializarVencimientos } from "../src/domain/materializacion";
import { revisarCasilla } from "../src/lib/casilla";
import { fuenteRealIndices } from "../src/lib/fuentes-indices";
import { canalesHabilitados, crearNotificadores } from "../src/lib/notificaciones";
import { hoyISO } from "../src/lib/hoy";

const STORAGE_RAIZ = process.env.STORAGE_DIR ?? "./storage";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

async function cicloDiario() {
  const hoy = hoyISO();
  // materializarVencimientos ya registra su propio JobRun; el lock va afuera.
  const mat = await correrJob(prisma, "ciclo_materializar", () =>
    materializarVencimientos(prisma, { hoy }),
  );
  const idx = await correrJob(prisma, "sincronizar_indices", () =>
    sincronizarIndices(prisma, fuenteRealIndices, { hoy }),
  );
  const aj = await correrJob(prisma, "proponer_ajustes", () => proponerAjustes(prisma, { hoy }));
  const gen = await correrJob(prisma, "generar_alertas", () =>
    generarAlertas(prisma, { hoy, canales: canalesHabilitados() }),
  );
  console.log(
    `[worker] ciclo diario ${hoy}:`,
    mat.resultado,
    idx.resultado,
    aj.resultado,
    gen.resultado,
  );
}

async function ingestaEmails() {
  const res = await correrJob(prisma, "revisar_casilla", () =>
    revisarCasilla(prisma, { storageRaiz: STORAGE_RAIZ }),
  );
  if (res.ejecutado && res.resultado?.configurada) {
    const { procesados, revision, errores } = res.resultado;
    if (procesados || revision || errores) {
      console.log("[worker] casilla:", res.resultado);
    }
  }
}

async function envioAlertas() {
  const res = await correrJob(prisma, "procesar_alertas", () =>
    procesarAlertas(prisma, { ahora: new Date(), notificadores: crearNotificadores() }),
  );
  if (res.ejecutado && res.resultado && (res.resultado.enviadas || res.resultado.fallidas)) {
    console.log("[worker] envío:", res.resultado);
  }
}

async function main() {
  const canales = canalesHabilitados();
  console.log(`[worker] arrancando. Canales habilitados: ${canales.join(", ") || "(ninguno)"}`);

  if (process.argv.includes("--once")) {
    await cicloDiario();
    await ingestaEmails();
    await envioAlertas();
    await prisma.$disconnect();
    return;
  }

  // Diario 07:00 AR, casilla cada 30 min, alertas cada 15 (ver domain/agenda).
  // Se mira cada minuto en vez de programar cada hora exacta: node-cron descarta
  // la ejecución si la compu estaba suspendida en ese momento.
  const correr: Record<Tarea, () => Promise<void>> = {
    diario: cicloDiario,
    casilla: ingestaEmails,
    alertas: envioAlertas,
  };
  let ultimos = turnosDe(new Date());
  cron.schedule("* * * * *", async () => {
    const actuales = turnosDe(new Date());
    const pendientes = tareasPendientes(ultimos, actuales);
    ultimos = actuales; // antes de correr: una tarea lenta no se dispara dos veces
    for (const tarea of pendientes) await correr[tarea]().catch(console.error);
  });

  // una pasada al arrancar, para no esperar al próximo cron
  await cicloDiario().catch(console.error);
  await ingestaEmails().catch(console.error);
  await envioAlertas().catch(console.error);
}

void main();
