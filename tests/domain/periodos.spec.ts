// SPEC: generación de períodos y fechas de vencimiento.
// Reglas (plan auditado):
// - Períodos como rango [desde, hasta] + label legible; nunca un string ambiguo.
// - Alineados al ancla (vigenciaDesde de la obligación / inicio de contrato).
// - Horizonte de materialización configurable por periodicidad
//   (mensual 3 meses, anual 13 meses por default).
// - Día de vencimiento clampado en meses cortos (31 → 30/28/29).
// - Fechas como ISO date strings (YYYY-MM-DD): el dominio no toca TZ.
import { describe, expect, it } from "vitest";
import {
  HORIZONTE_MESES_DEFAULT,
  addMonths,
  fechaVencimientoDelPeriodo,
  generarPeriodos,
} from "@/domain/periodos";

describe("addMonths", () => {
  it("suma meses simples", () => {
    expect(addMonths("2026-06-01", 1)).toBe("2026-07-01");
    expect(addMonths("2026-06-15", 3)).toBe("2026-09-15");
  });

  it("cruza el año", () => {
    expect(addMonths("2026-11-01", 2)).toBe("2027-01-01");
  });

  it("clampa el día al largo del mes destino", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29"); // bisiesto
    expect(addMonths("2026-03-31", 1)).toBe("2026-04-30");
  });
});

describe("generarPeriodos", () => {
  it("mensual: períodos de un mes calendario alineados al ancla", () => {
    const periodos = generarPeriodos({
      periodicidad: "MENSUAL",
      ancla: "2026-04-01",
      hasta: "2026-08-15",
    });
    expect(periodos.map((p) => p.label)).toEqual([
      "2026-04",
      "2026-05",
      "2026-06",
      "2026-07",
      "2026-08",
    ]);
    expect(periodos[0]).toEqual({
      desde: "2026-04-01",
      hasta: "2026-04-30",
      label: "2026-04",
    });
  });

  it("bimestral: bloques de 2 meses desde el ancla", () => {
    const periodos = generarPeriodos({
      periodicidad: "BIMESTRAL",
      ancla: "2026-04-01",
      hasta: "2026-09-30",
    });
    expect(periodos).toEqual([
      { desde: "2026-04-01", hasta: "2026-05-31", label: "2026-04/05" },
      { desde: "2026-06-01", hasta: "2026-07-31", label: "2026-06/07" },
      { desde: "2026-08-01", hasta: "2026-09-30", label: "2026-08/09" },
    ]);
  });

  it("bimestral cruzando año: label con ambos años", () => {
    const periodos = generarPeriodos({
      periodicidad: "BIMESTRAL",
      ancla: "2026-12-01",
      hasta: "2027-01-31",
    });
    expect(periodos[0].label).toBe("2026-12/2027-01");
  });

  it("anual alineado a enero: label es el año", () => {
    const periodos = generarPeriodos({
      periodicidad: "ANUAL",
      ancla: "2026-01-01",
      hasta: "2026-12-31",
    });
    expect(periodos).toEqual([
      { desde: "2026-01-01", hasta: "2026-12-31", label: "2026" },
    ]);
  });

  it("anual no alineado: label con rango completo", () => {
    const periodos = generarPeriodos({
      periodicidad: "ANUAL",
      ancla: "2026-04-01",
      hasta: "2027-03-31",
    });
    expect(periodos[0].label).toBe("2026-04/2027-03");
  });

  it("filtra períodos anteriores a 'desde' (no materializar el pasado)", () => {
    const periodos = generarPeriodos({
      periodicidad: "MENSUAL",
      ancla: "2026-01-01",
      desde: "2026-05-10", // hoy: el período que contiene esta fecha SÍ entra
      hasta: "2026-07-01",
    });
    expect(periodos.map((p) => p.label)).toEqual(["2026-05", "2026-06", "2026-07"]);
  });

  it("ancla a mitad de mes: períodos respetan el día del ancla", () => {
    const periodos = generarPeriodos({
      periodicidad: "MENSUAL",
      ancla: "2026-04-15",
      hasta: "2026-06-14",
    });
    expect(periodos[0]).toEqual({
      desde: "2026-04-15",
      hasta: "2026-05-14",
      label: "2026-04",
    });
    expect(periodos[1].desde).toBe("2026-05-15");
  });

  it("vacío si el ancla está después del horizonte", () => {
    expect(
      generarPeriodos({ periodicidad: "MENSUAL", ancla: "2027-01-01", hasta: "2026-12-01" }),
    ).toEqual([]);
  });
});

describe("fechaVencimientoDelPeriodo", () => {
  it("usa el día indicado dentro del mes de inicio del período", () => {
    expect(fechaVencimientoDelPeriodo("2026-06-01", 10)).toBe("2026-06-10");
  });

  it("clampa el día en meses cortos", () => {
    expect(fechaVencimientoDelPeriodo("2026-02-01", 31)).toBe("2026-02-28");
    expect(fechaVencimientoDelPeriodo("2028-02-01", 30)).toBe("2028-02-29"); // bisiesto
    expect(fechaVencimientoDelPeriodo("2026-04-01", 31)).toBe("2026-04-30");
  });
});

describe("HORIZONTE_MESES_DEFAULT", () => {
  it("horizonte por periodicidad según el plan (mensual corto, anual 13)", () => {
    expect(HORIZONTE_MESES_DEFAULT.MENSUAL).toBe(3);
    expect(HORIZONTE_MESES_DEFAULT.ANUAL).toBe(13);
    expect(HORIZONTE_MESES_DEFAULT.BIMESTRAL).toBeGreaterThanOrEqual(4);
  });
});
