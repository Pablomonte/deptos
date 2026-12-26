// Derivación del estado de pago. La verdad es la Σ de PagoAplicacion:
// este estado NUNCA se escribe a mano (regla del plan auditado).
import { Decimal } from "./decimal";

export type EstadoPago = "SIN_PAGOS" | "PARCIAL" | "PAGADO" | "ANULADO";

type MontoInput = string | Decimal | null | undefined;

export function derivarEstadoPago(input: {
  montoEsperado: MontoInput;
  montoFacturado: MontoInput;
  sumaAplicaciones: string | Decimal;
  anulado?: boolean;
}): EstadoPago {
  if (input.anulado) return "ANULADO";

  const suma = new Decimal(input.sumaAplicaciones);
  if (suma.lte(0)) return "SIN_PAGOS";

  // Objetivo a cubrir: la factura real pisa al estimado.
  const objetivo = input.montoFacturado ?? input.montoEsperado;
  if (objetivo == null) return "PARCIAL"; // desconocido → nunca PAGADO

  return suma.gte(new Decimal(objetivo)) ? "PAGADO" : "PARCIAL";
}

/** "En mora" se deriva, no se persiste. El día del vencimiento aún no es mora. */
export function enMora(input: {
  fechaVencimiento: string; // YYYY-MM-DD
  hoy: string; // YYYY-MM-DD
  estadoPago: EstadoPago;
}): boolean {
  if (input.estadoPago === "PAGADO" || input.estadoPago === "ANULADO") return false;
  return input.hoy > input.fechaVencimiento; // ISO compara lexicográficamente
}
