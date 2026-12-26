// SPEC: derivación de estado de pago y mora.
// Reglas (plan auditado):
// - La verdad es la Σ de PagoAplicacion: estadoPago NUNCA se escribe a mano.
// - Objetivo a cubrir = montoFacturado ?? montoEsperado.
// - Si ambos NULL (variable sin factura): con pagos queda PARCIAL — nunca PAGADO.
// - ANULADO es manual y pisa todo.
// - "En mora" se DERIVA (fecha vencida y no pagado); no se persiste.
import { describe, expect, it } from "vitest";
import { derivarEstadoPago, enMora } from "@/domain/estado-pago";

describe("derivarEstadoPago", () => {
  it("sin aplicaciones → SIN_PAGOS", () => {
    expect(
      derivarEstadoPago({ montoEsperado: "650000.00", montoFacturado: null, sumaAplicaciones: "0" }),
    ).toBe("SIN_PAGOS");
  });

  it("suma menor al objetivo → PARCIAL", () => {
    expect(
      derivarEstadoPago({ montoEsperado: "650000.00", montoFacturado: null, sumaAplicaciones: "300000.00" }),
    ).toBe("PARCIAL");
  });

  it("suma igual al objetivo → PAGADO", () => {
    expect(
      derivarEstadoPago({ montoEsperado: "650000.00", montoFacturado: null, sumaAplicaciones: "650000.00" }),
    ).toBe("PAGADO");
  });

  it("suma mayor al objetivo (redondeos/recargos menores) → PAGADO", () => {
    expect(
      derivarEstadoPago({ montoEsperado: "650000.00", montoFacturado: null, sumaAplicaciones: "650000.01" }),
    ).toBe("PAGADO");
  });

  it("montoFacturado pisa a montoEsperado como objetivo", () => {
    // estimado 40000 pero la factura real fue 52300.50
    expect(
      derivarEstadoPago({ montoEsperado: "40000.00", montoFacturado: "52300.50", sumaAplicaciones: "40000.00" }),
    ).toBe("PARCIAL");
    expect(
      derivarEstadoPago({ montoEsperado: "40000.00", montoFacturado: "52300.50", sumaAplicaciones: "52300.50" }),
    ).toBe("PAGADO");
  });

  it("objetivo desconocido (ambos NULL) con pagos → PARCIAL, nunca PAGADO", () => {
    expect(
      derivarEstadoPago({ montoEsperado: null, montoFacturado: null, sumaAplicaciones: "100000.00" }),
    ).toBe("PARCIAL");
  });

  it("objetivo desconocido sin pagos → SIN_PAGOS", () => {
    expect(
      derivarEstadoPago({ montoEsperado: null, montoFacturado: null, sumaAplicaciones: "0" }),
    ).toBe("SIN_PAGOS");
  });

  it("anulado pisa todo", () => {
    expect(
      derivarEstadoPago({
        montoEsperado: "650000.00",
        montoFacturado: null,
        sumaAplicaciones: "650000.00",
        anulado: true,
      }),
    ).toBe("ANULADO");
  });
});

describe("enMora", () => {
  it("vencido y no pagado → en mora", () => {
    expect(enMora({ fechaVencimiento: "2026-05-10", hoy: "2026-06-03", estadoPago: "SIN_PAGOS" })).toBe(true);
    expect(enMora({ fechaVencimiento: "2026-05-10", hoy: "2026-06-03", estadoPago: "PARCIAL" })).toBe(true);
  });

  it("vencido pero PAGADO → no está en mora", () => {
    expect(enMora({ fechaVencimiento: "2026-05-10", hoy: "2026-06-03", estadoPago: "PAGADO" })).toBe(false);
  });

  it("el día del vencimiento todavía no está en mora", () => {
    expect(enMora({ fechaVencimiento: "2026-06-03", hoy: "2026-06-03", estadoPago: "SIN_PAGOS" })).toBe(false);
  });

  it("futuro → no está en mora", () => {
    expect(enMora({ fechaVencimiento: "2026-07-10", hoy: "2026-06-03", estadoPago: "SIN_PAGOS" })).toBe(false);
  });

  it("ANULADO nunca está en mora", () => {
    expect(enMora({ fechaVencimiento: "2026-05-10", hoy: "2026-06-03", estadoPago: "ANULADO" })).toBe(false);
  });
});
