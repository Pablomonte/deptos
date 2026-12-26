// SPEC (integración): propuesta automática de ajustes.
// Reglas (plan auditado):
// - Hitos cada periodicidadAjusteMeses desde fechaBaseAjuste, dentro de una
//   ventana (hoy + ventanaDias) y nunca después del fin del contrato.
// - ICL: coeficiente = índice(fecha hito) / índice(fecha hito anterior — o base si es el 1º).
// - IPC: coeficiente = 1 + SUMA de las variaciones mensuales de los últimos N
//   meses publicados (convención del contrato; NO acumulada/compuesta).
// - montoAnterior = monto vigente al hito (encadena ajustes APLICADOS).
// - La propuesta queda aplicado=false: la APLICACIÓN es siempre humana.
// - Idempotente (UNIQUE contratoId+periodoDesde). Sin datos de índice → no propone.
// - No propone el hito k si el k-1 sigue sin aplicar (encadenaría un monto no confirmado).
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { proponerAjustes } from "@/domain/ajustes-flujo";
import { createTestClient, truncateAll } from "../helpers/db";
import { crearContratoBasico } from "../helpers/fixtures";

const prisma = createTestClient();

beforeEach(() => truncateAll(prisma));
afterAll(() => prisma.$disconnect());

// Contrato base: inicio 2026-04-01, ICL trimestral → hitos 07-01, 10-01, 2027-01-01…
async function setupIndices() {
  await prisma.valorIndice.createMany({
    data: [
      { indice: "ICL", fecha: new Date("2026-04-01"), valor: "30.00" },
      { indice: "ICL", fecha: new Date("2026-06-30"), valor: "32.85" },
      { indice: "ICL", fecha: new Date("2026-07-01"), valor: "33.00" },
      { indice: "ICL", fecha: new Date("2026-10-01"), valor: "36.30" },
    ],
  });
}

describe("proponerAjustes", () => {
  it("propone el primer hito con coeficiente índice(hito)/índice(base)", async () => {
    await setupIndices();
    const { contrato } = await crearContratoBasico(prisma);

    const res = await proponerAjustes(prisma, { hoy: "2026-06-25", ventanaDias: 10 });
    expect(res.propuestos).toBe(1);

    const ajuste = await prisma.ajusteAlquiler.findFirstOrThrow({
      where: { contratoId: contrato.id },
    });
    expect(ajuste.aplicado).toBe(false); // confirmación humana obligatoria
    expect(ajuste.fechaEfectiva.toISOString().slice(0, 10)).toBe("2026-07-01");
    expect(ajuste.indiceUsado).toBe("ICL");
    expect(ajuste.coeficiente?.toString()).toBe("1.1"); // 33.00 / 30.00
    expect(ajuste.montoAnterior.toString()).toBe("650000");
    expect(ajuste.montoNuevo.toString()).toBe("715000"); // 650000 × 1.1
  });

  it("es idempotente", async () => {
    await setupIndices();
    await crearContratoBasico(prisma);

    await proponerAjustes(prisma, { hoy: "2026-06-25", ventanaDias: 10 });
    const res = await proponerAjustes(prisma, { hoy: "2026-06-25", ventanaDias: 10 });
    expect(res.propuestos).toBe(0);
    expect(await prisma.ajusteAlquiler.count()).toBe(1);
  });

  it("sin datos de índice no propone (queda para la próxima corrida)", async () => {
    await crearContratoBasico(prisma); // sin ValorIndice cargado
    const res = await proponerAjustes(prisma, { hoy: "2026-06-25", ventanaDias: 10 });
    expect(res.propuestos).toBe(0);
  });

  it("hito fuera de la ventana no se propone todavía", async () => {
    await setupIndices();
    await crearContratoBasico(prisma);
    const res = await proponerAjustes(prisma, { hoy: "2026-05-01", ventanaDias: 10 });
    expect(res.propuestos).toBe(0); // hito 07-01 está a 61 días
  });

  it("no encadena: el hito 2 no se propone mientras el 1 siga sin aplicar", async () => {
    await setupIndices();
    const { contrato } = await crearContratoBasico(prisma);

    await proponerAjustes(prisma, { hoy: "2026-06-25", ventanaDias: 10 }); // propone 07-01
    const res = await proponerAjustes(prisma, { hoy: "2026-09-25", ventanaDias: 10 });
    expect(res.propuestos).toBe(0); // 10-01 espera a que 07-01 se confirme

    // se aplica el 1º → ahora sí propone el 2º, encadenado sobre el monto confirmado
    await prisma.ajusteAlquiler.updateMany({
      where: { contratoId: contrato.id },
      data: { aplicado: true },
    });
    const res2 = await proponerAjustes(prisma, { hoy: "2026-09-25", ventanaDias: 10 });
    expect(res2.propuestos).toBe(1);

    const segundo = await prisma.ajusteAlquiler.findFirstOrThrow({
      where: { contratoId: contrato.id, aplicado: false },
    });
    expect(segundo.fechaEfectiva.toISOString().slice(0, 10)).toBe("2026-10-01");
    expect(segundo.coeficiente?.toString()).toBe("1.1"); // 36.30 / 33.00
    expect(segundo.montoAnterior.toString()).toBe("715000"); // monto del 1º aplicado
    expect(segundo.montoNuevo.toString()).toBe("786500");
  });

  it("refresca una propuesta pendiente cuando llegan datos nuevos del índice", async () => {
    // Propuesta anticipada: al 06-25 el último ICL disponible es del 06-20.
    await prisma.valorIndice.createMany({
      data: [
        { indice: "ICL", fecha: new Date("2026-04-01"), valor: "30.00" },
        { indice: "ICL", fecha: new Date("2026-06-20"), valor: "32.40" },
      ],
    });
    const { contrato } = await crearContratoBasico(prisma);

    await proponerAjustes(prisma, { hoy: "2026-06-25", ventanaDias: 10 });
    let ajuste = await prisma.ajusteAlquiler.findFirstOrThrow({ where: { contratoId: contrato.id } });
    expect(ajuste.coeficiente?.toString()).toBe("1.08"); // 32.40/30.00 — provisorio

    // Llega el ICL real del día del hito → la propuesta PENDIENTE se refresca.
    await prisma.valorIndice.create({
      data: { indice: "ICL", fecha: new Date("2026-07-01"), valor: "33.00" },
    });
    const res = await proponerAjustes(prisma, { hoy: "2026-07-01", ventanaDias: 10 });
    expect(res.propuestos).toBe(0); // no crea otra: refresca la existente

    ajuste = await prisma.ajusteAlquiler.findUniqueOrThrow({ where: { id: ajuste.id } });
    expect(ajuste.coeficiente?.toString()).toBe("1.1"); // 33.00/30.00 — actualizado
    expect(ajuste.montoNuevo.toString()).toBe("715000");
    expect(ajuste.aplicado).toBe(false);
  });

  it("una propuesta APLICADA no se refresca aunque cambie el índice", async () => {
    await setupIndices();
    const { contrato } = await crearContratoBasico(prisma);
    await proponerAjustes(prisma, { hoy: "2026-06-25", ventanaDias: 10 });
    await prisma.ajusteAlquiler.updateMany({
      where: { contratoId: contrato.id },
      data: { aplicado: true },
    });

    await prisma.valorIndice.create({
      data: { indice: "ICL", fecha: new Date("2026-07-02"), valor: "99.00" },
    });
    await proponerAjustes(prisma, { hoy: "2026-07-02", ventanaDias: 10 });

    const aplicado = await prisma.ajusteAlquiler.findFirstOrThrow({
      where: { contratoId: contrato.id, aplicado: true },
    });
    expect(aplicado.coeficiente?.toString()).toBe("1.1"); // congelado al aplicar
  });

  it("ignora contratos sin índice automático o no vigentes", async () => {
    await setupIndices();
    const { contrato: manual } = await crearContratoBasico(prisma);
    await prisma.contrato.update({
      where: { id: manual.id },
      data: { indicePactado: "MANUAL" },
    });
    const { contrato: borrador } = await crearContratoBasico(prisma, { estado: "BORRADOR" });
    void borrador;

    const res = await proponerAjustes(prisma, { hoy: "2026-06-25", ventanaDias: 10 });
    expect(res.propuestos).toBe(0);
  });
});

describe("proponerAjustes — IPC por suma de variaciones mensuales", () => {
  // niveles IPC mensuales: 100 → 102 (+2%) → 105.06 (+3%) → 106.1106 (+1%) ⇒ suma 6%
  async function setupIpc() {
    await prisma.valorIndice.createMany({
      data: [
        { indice: "IPC", fecha: new Date("2025-10-01"), valor: "100" },
        { indice: "IPC", fecha: new Date("2025-11-01"), valor: "102" },
        { indice: "IPC", fecha: new Date("2025-12-01"), valor: "105.06" },
        { indice: "IPC", fecha: new Date("2026-01-01"), valor: "106.1106" },
      ],
    });
  }
  // Contrato IPC trimestral, base 2025-11-01 → primer hito 2026-02-01.
  const ipcOverrides = { fechaInicio: "2025-11-01", indicePactado: "IPC" as const };

  it("coeficiente = 1 + suma de las variaciones de los últimos 3 meses", async () => {
    await setupIpc();
    const { contrato } = await crearContratoBasico(prisma, ipcOverrides);

    const res = await proponerAjustes(prisma, { hoy: "2026-02-01", ventanaDias: 10 });
    expect(res.propuestos).toBe(1);

    const ajuste = await prisma.ajusteAlquiler.findFirstOrThrow({ where: { contratoId: contrato.id } });
    expect(ajuste.aplicado).toBe(false); // confirmación humana obligatoria
    expect(ajuste.fechaEfectiva.toISOString().slice(0, 10)).toBe("2026-02-01");
    expect(ajuste.indiceUsado).toBe("IPC");
    expect(ajuste.coeficiente?.toString()).toBe("1.06"); // 2% + 3% + 1%
    expect(ajuste.montoAnterior.toString()).toBe("650000");
    expect(ajuste.montoNuevo.toString()).toBe("689000"); // 650000 × 1.06
  });

  it("usa SOLO los últimos 3 meses publicados (ignora meses más viejos)", async () => {
    await setupIpc();
    // un mes muy viejo con variación enorme que NO debe entrar en la suma
    await prisma.valorIndice.create({ data: { indice: "IPC", fecha: new Date("2025-09-01"), valor: "50" } });
    const { contrato } = await crearContratoBasico(prisma, ipcOverrides);

    await proponerAjustes(prisma, { hoy: "2026-02-01", ventanaDias: 10 });
    const ajuste = await prisma.ajusteAlquiler.findFirstOrThrow({ where: { contratoId: contrato.id } });
    expect(ajuste.coeficiente?.toString()).toBe("1.06"); // sigue siendo 6%
  });

  it("corrida atrasada: usa los 3 meses ANTERIORES al hito, no los más nuevos", async () => {
    await setupIpc(); // niveles oct'25..ene'26 (variaciones nov/dic/ene = 2/3/1)
    // meses POSTERIORES al hito de feb (no deben entrar aunque ya existan en junio)
    await prisma.valorIndice.createMany({
      data: [
        { indice: "IPC", fecha: new Date("2026-02-01"), valor: "150" }, // saltos enormes
        { indice: "IPC", fecha: new Date("2026-03-01"), valor: "200" },
        { indice: "IPC", fecha: new Date("2026-04-01"), valor: "260" },
      ],
    });
    const { contrato } = await crearContratoBasico(prisma, ipcOverrides);

    // se corre en junio (atrasado) para el hito de febrero
    await proponerAjustes(prisma, { hoy: "2026-06-04", ventanaDias: 10 });
    const ajuste = await prisma.ajusteAlquiler.findFirstOrThrow({ where: { contratoId: contrato.id } });
    expect(ajuste.fechaEfectiva.toISOString().slice(0, 10)).toBe("2026-02-01");
    expect(ajuste.coeficiente?.toString()).toBe("1.06"); // nov/dic/ene, NO feb/mar/abr
  });

  it("sin suficientes meses de IPC no propone (espera la próxima corrida)", async () => {
    await prisma.valorIndice.createMany({
      data: [
        { indice: "IPC", fecha: new Date("2025-12-01"), valor: "102" },
        { indice: "IPC", fecha: new Date("2026-01-01"), valor: "105.06" },
      ], // solo 2 niveles → 1 variación; faltan para 3 meses
    });
    await crearContratoBasico(prisma, ipcOverrides);

    const res = await proponerAjustes(prisma, { hoy: "2026-02-01", ventanaDias: 10 });
    expect(res.propuestos).toBe(0);
  });
});
