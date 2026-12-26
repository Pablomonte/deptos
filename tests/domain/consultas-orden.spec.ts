// SPEC (pura): orden de las listas del dashboard, elegido por URL (?orden=).
// - fecha (default): lo que vence antes, primero.
// - inmueble / tipo: agrupa por ese dato y, dentro de cada grupo, por fecha.
// - Un valor desconocido en la URL cae al default (nunca rompe la pantalla).
import { describe, expect, it } from "vitest";
import { ordenarFilas, parsearOrden, type FilaVencimiento } from "@/domain/consultas";

const fila = (inmuebleAlias: string, tipo: string, fechaVencimiento: string) =>
  ({ inmuebleAlias, tipo, fechaVencimiento }) as FilaVencimiento;

const filas = [
  fila("Colón", "EDENOR", "2027-01-01"),
  fila("Belgrano", "METROGAS", "2027-01-05"),
  fila("Ávila", "ALQUILER", "2027-01-07"),
  fila("Colón", "ALQUILER", "2027-01-05"),
  fila("Belgrano", "ALQUILER", "2027-01-03"),
];
const ver = (f: FilaVencimiento[]) => f.map((x) => `${x.inmuebleAlias} ${x.tipo}`);

describe("ordenarFilas", () => {
  it("por fecha", () => {
    expect(ver(ordenarFilas(filas, "fecha"))).toEqual([
      "Colón EDENOR", "Belgrano ALQUILER", "Belgrano METROGAS", "Colón ALQUILER", "Ávila ALQUILER",
    ]);
  });

  it("por inmueble (con acentos en su lugar) y dentro por fecha", () => {
    expect(ver(ordenarFilas(filas, "inmueble"))).toEqual([
      "Ávila ALQUILER", "Belgrano ALQUILER", "Belgrano METROGAS", "Colón EDENOR", "Colón ALQUILER",
    ]);
  });

  it("por tipo y dentro por fecha", () => {
    expect(ver(ordenarFilas(filas, "tipo"))).toEqual([
      "Belgrano ALQUILER", "Colón ALQUILER", "Ávila ALQUILER", "Colón EDENOR", "Belgrano METROGAS",
    ]);
  });

  it("no modifica la lista original", () => {
    const copia = [...filas];
    ordenarFilas(filas, "tipo");
    expect(filas).toEqual(copia);
  });
});

describe("parsearOrden", () => {
  it("acepta los valores conocidos y cae a fecha con cualquier otro", () => {
    expect(parsearOrden("inmueble")).toBe("inmueble");
    expect(parsearOrden("tipo")).toBe("tipo");
    expect(parsearOrden(undefined)).toBe("fecha");
    expect(parsearOrden("cualquiera")).toBe("fecha");
    expect(parsearOrden(["tipo", "inmueble"])).toBe("fecha");
  });
});
