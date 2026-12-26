// SPEC (pura): cómo se agrupa la cola de revisión. Todo sigue en REVISION (nada
// se descarta solo); solo cambia en qué grupo se muestra:
// - "revisar": lo accionable, arriba.
// - "ajena": facturas de cuentas/domicilios que no están en deptos.
// - "no_factura": publicidad, encuestas, avisos de seguridad.
// Ante la duda, "revisar".
import { describe, expect, it } from "vitest";
import { clasificarIngesta } from "@/domain/ingesta-admin";

const c = (asunto: string, payload: object = {}, tieneCuenta = false) =>
  clasificarIngesta({ asunto, payload: payload as Record<string, unknown>, tieneCuenta });

describe("clasificarIngesta", () => {
  it.each([
    "Tu opinión es importante para nosotros",
    "Alerta de seguridad",
    "Tu trámite fue gestionado",
    "¿Todavía no creaste tu perfil en el nuevo Portal de Empleo UNLP?",
  ])("no es factura: %s", (asunto) => expect(c(asunto)).toBe("no_factura"));

  it("cuenta o domicilio que no está en deptos → ajena", () => {
    expect(c("Factura MetroGAS", { identificador: "40000000001", monto: "1.00" })).toBe("ajena");
    expect(c("Vencimiento de tu factura", { domicilio: "MORENO 98077 A" })).toBe("ajena");
  });

  it("si la cuenta es propia, siempre se revisa", () => {
    expect(c("Tu factura está disponible", { identificador: "1" }, true)).toBe("revisar");
  });

  it("ante la duda, se revisa", () => {
    expect(c("Vencimiento de tu factura")).toBe("revisar"); // parece factura, sin datos
    expect(c("Metrogas", { storagePath: "x.pdf" })).toBe("revisar"); // trae PDF
    // pide una acción de la persona: no esconderlo
    expect(c("Confirmación de reenvío de Gmail: recibir correo de x@gmail.com")).toBe("revisar");
  });
});
