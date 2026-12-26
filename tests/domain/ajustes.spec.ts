// SPEC: ajuste de alquiler (libre pacto post DNU 70/2023 — todo configurable).
// Reglas (plan auditado):
// - Hitos cada periodicidadAjusteMeses desde fechaBaseAjuste.
// - ICL: coeficiente = valor(hito) / valor(base), Decimal(20,8) half-up.
// - IPC: coeficiente = 1 + SUMA de las variaciones mensuales de los últimos N
//   meses publicados (convención del contrato; NO acumulada/compuesta).
// - montoNuevo = montoAnterior × coeficiente, Decimal(14,2) half-up.
// - El monto vigente encadena SOLO ajustes con aplicado=true (confirmación humana).
import { describe, expect, it } from "vitest";
import {
  calcularCoeficiente,
  coeficienteIpcSuma,
  hitosDeAjuste,
  montoAjustado,
  montoVigente,
} from "@/domain/ajustes";

describe("hitosDeAjuste", () => {
  it("trimestral: hitos cada 3 meses desde la base (la base no es hito)", () => {
    expect(
      hitosDeAjuste({ fechaBase: "2026-04-01", periodicidadMeses: 3, hasta: "2027-01-01" }),
    ).toEqual(["2026-07-01", "2026-10-01", "2027-01-01"]);
  });

  it("sin periodicidad → sin hitos", () => {
    expect(hitosDeAjuste({ fechaBase: "2026-04-01", periodicidadMeses: null, hasta: "2027-01-01" })).toEqual([]);
  });
});

describe("calcularCoeficiente", () => {
  it("divide valor hito / valor base con 8 decimales", () => {
    // Valores estilo ICL reales (serie diaria del BCRA)
    expect(calcularCoeficiente("28.71", "33.34").toString()).toBe("1.16126785");
  });

  it("redondea half-up en el 8º decimal", () => {
    // 1/3 = 0.333333333... → 0.33333333
    expect(calcularCoeficiente("3", "1").toString()).toBe("0.33333333");
    // 2/3 = 0.666666666... → 0.66666667
    expect(calcularCoeficiente("3", "2").toString()).toBe("0.66666667");
  });

  it("rechaza valor base cero o negativo", () => {
    expect(() => calcularCoeficiente("0", "33.34")).toThrow();
    expect(() => calcularCoeficiente("-1", "33.34")).toThrow();
  });
});

describe("coeficienteIpcSuma — suma de variaciones mensuales", () => {
  it("suma las variaciones de los últimos N meses → 1 + Σ", () => {
    // niveles: 100 → 102 (+2%) → 105.06 (+3%) → 106.1106 (+1%); suma = 6% → 1.06
    expect(coeficienteIpcSuma({ nivelesAsc: ["100", "102", "105.06", "106.1106"], meses: 3 })).toBe("1.06000000");
  });

  it("toma SOLO los últimos N meses aunque haya más historia", () => {
    // el 50 inicial (variación enorme) NO debe contar: solo los últimos 3 saltos
    expect(
      coeficienteIpcSuma({ nivelesAsc: ["50", "100", "102", "105.06", "106.1106"], meses: 3 }),
    ).toBe("1.06000000");
  });

  it("NO es lo mismo que la inflación acumulada (compuesta)", () => {
    // 10% tres meses: suma = 30% → 1.30 (compuesta sería 1.10³ = 1.331)
    expect(coeficienteIpcSuma({ nivelesAsc: ["100", "110", "121", "133.1"], meses: 3 })).toBe("1.30000000");
  });

  it("datos insuficientes (< N+1 niveles) → null", () => {
    expect(coeficienteIpcSuma({ nivelesAsc: ["100", "102"], meses: 3 })).toBeNull();
  });
});

describe("montoAjustado", () => {
  it("multiplica y redondea a centavos half-up", () => {
    expect(montoAjustado("650000.00", "1.16126785").toString()).toBe("754824.10");
  });

  it("caso de redondeo exacto en el centavo", () => {
    expect(montoAjustado("100.00", "1.00005").toString()).toBe("100.01"); // 100.005 → half-up
  });
});

describe("montoVigente", () => {
  const ajustes = [
    { fechaEfectiva: "2026-07-01", montoNuevo: "754824.10", aplicado: true },
    { fechaEfectiva: "2026-10-01", montoNuevo: "830000.00", aplicado: true },
    { fechaEfectiva: "2027-01-01", montoNuevo: "900000.00", aplicado: false }, // propuesto, NO confirmado
  ];

  it("antes del primer ajuste → monto inicial", () => {
    expect(montoVigente({ montoInicial: "650000.00", ajustes, fecha: "2026-06-15" }).toString()).toBe("650000.00");
  });

  it("entre ajustes → el último aplicado con fechaEfectiva <= fecha", () => {
    expect(montoVigente({ montoInicial: "650000.00", ajustes, fecha: "2026-08-01" }).toString()).toBe("754824.10");
    expect(montoVigente({ montoInicial: "650000.00", ajustes, fecha: "2026-10-01" }).toString()).toBe("830000.00");
  });

  it("los ajustes NO aplicados (sin confirmación humana) se ignoran", () => {
    expect(montoVigente({ montoInicial: "650000.00", ajustes, fecha: "2027-02-01" }).toString()).toBe("830000.00");
  });

  it("sin ajustes → siempre el inicial", () => {
    expect(montoVigente({ montoInicial: "650000.00", ajustes: [], fecha: "2027-01-01" }).toString()).toBe("650000.00");
  });
});
