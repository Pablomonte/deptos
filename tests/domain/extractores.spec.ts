// SPEC: extractores locales de facturas (parser local PRIMERO; LLM solo
// fallback — regla del plan). Funciones puras sobre TEXTO ya extraído del PDF.
// Manejan formato argentino: $ 48.200,50 · fechas DD/MM/AAAA.
import { describe, expect, it } from "vitest";
import {
  coincideDomicilio,
  elegirLectura,
  extraerDatosFactura,
  htmlATexto,
  normalizarIdentificador,
} from "@/domain/extractores";

describe("extraerDatosFactura — Edenor", () => {
  const texto = `
    EDENOR S.A. - Distribuidora de energía
    N° de cliente: 30-1234567-8
    Período facturado: 05/2026
    Vencimiento: 20/06/2026
    Total a pagar: $ 48.200,50
  `;

  it("extrae proveedor, identificador, monto y vencimiento", () => {
    const d = extraerDatosFactura(texto, "facturadigital@edenor.com.ar");
    expect(d.proveedor).toBe("EDENOR");
    expect(d.identificador).toBe("30-1234567-8");
    expect(d.monto).toBe("48200.50");
    expect(d.fechaVencimiento).toBe("2026-06-20");
  });
});

describe("extraerDatosFactura — AySA", () => {
  const texto = `
    AySA - Agua y Saneamientos Argentinos
    Número de cuenta: 0001-000111-222
    Total a pagar $12.345,00
    Fecha de vencimiento: 15/07/2026
  `;

  it("extrae los datos", () => {
    const d = extraerDatosFactura(texto, "facturas@aysa.com.ar");
    expect(d.proveedor).toBe("AYSA");
    expect(d.identificador).toBe("0001-000111-222");
    expect(d.monto).toBe("12345.00");
    expect(d.fechaVencimiento).toBe("2026-07-15");
  });
});

describe("extraerDatosFactura — Metrogas", () => {
  it("detecta por remitente y extrae", () => {
    const d = extraerDatosFactura(
      `MetroGAS S.A.\nN° de cliente: 4001234567\n1er Vencimiento: 25/06/2026\nTotal a pagar: $ 9.876,54`,
      "info@metrogas.com.ar",
    );
    expect(d.proveedor).toBe("METROGAS");
    expect(d.identificador).toBe("4001234567");
    expect(d.monto).toBe("9876.54");
    expect(d.fechaVencimiento).toBe("2026-06-25");
  });
});

describe("extraerDatosFactura — AGIP/ABL", () => {
  it("extrae la partida", () => {
    const d = extraerDatosFactura(
      `GCBA - AGIP\nInmobiliario / ABL\nPartida: 123456-7\nVencimiento: 12/06/2026\nTotal a pagar: $ 30.000,00`,
      "no-responder@agip.gob.ar",
    );
    expect(d.proveedor).toBe("ABL_AGIP");
    expect(d.identificador).toBe("123456-7");
    expect(d.monto).toBe("30000.00");
  });
});

describe("extraerDatosFactura — Metrogas HTML embebido (email real)", () => {
  // Texto visible del HTML de un email real: los rótulos TOTAL/VENCIMIENTO son
  // imágenes, pero los VALORES son texto — el monto y la fecha quedan adyacentes.
  const texto = `¡HOLA! JUANA PEREZ Te informamos que ya está disponible tu
    nueva factura de servicio. Número de cliente: 40000000001
    Dirección del suministro: 9 de Julio de 1816 500 3 C
    Fecha de emisión: 01/06/2026 Período de liquidación: 02/04/2026 A 30/04/2026
    Número de medidor: 20000001 Clase de lectura: Real Débito Automático: NO
    $ 10.856,28 16/06/2026 $ 0,00 46,72 m 3
    (*) Los importes de deuda no incluyen los recargos por mora.`;

  it("extrae cliente, monto y vencimiento del cuerpo HTML", () => {
    const d = extraerDatosFactura(texto, "no-reply@metrogas.com.ar");
    expect(d.proveedor).toBe("METROGAS");
    expect(d.identificador).toBe("40000000001");
    expect(d.monto).toBe("10856.28");
    expect(d.fechaVencimiento).toBe("2026-06-16");
  });
});

describe("htmlATexto", () => {
  it("quita tags y estilos, decodifica entidades y colapsa espacios", () => {
    const html = `<html><style>.x{color:red}</style><body>
      <table><tr><td>N&uacute;mero de cliente:</td><td>40000000001</td></tr></table>
      <p>Per&iacute;odo &nbsp; $ 10.856,28 &iexcl;HOLA!</p>
      <img src="x.png"><script>alert(1)</script></body></html>`;
    const texto = htmlATexto(html);
    expect(texto).toContain("Número de cliente: 40000000001");
    expect(texto).toContain("Período $ 10.856,28 ¡HOLA!");
    expect(texto).not.toContain("<");
    expect(texto).not.toContain("color:red");
    expect(texto).not.toContain("alert");
  });

  it("decodifica entidades numéricas", () => {
    expect(htmlATexto("&#209;and&#250;")).toBe("Ñandú");
  });
});

describe("extraerDatosFactura — Edenor factura digital reenviada (email real)", () => {
  // Fwd de la factura digital oficial: el remitente NO es Edenor (es quien
  // reenvía) y los datos vienen en el cuerpo. Formato real 2026.
  const texto = `---------- Forwarded message ---------
    De: Edenor <facturadigital@edenor.com>
    Subject: Tu factura esta disponible
    *Hola* *Perez Juan* Consultá el detalle de tu factura.
    Número de cuenta 5700000001 Domicilio CIUDAD DE ROSARIO 2100
    *TOTAL A PAGAR* *$78.970,4* VENCIMIENTO 09/06/2026 [image: Pagar]`;

  it("extrae todo aunque sea un reenvío (detección por contenido)", () => {
    const d = extraerDatosFactura(texto, "reenvia@example.com");
    expect(d.proveedor).toBe("EDENOR");
    expect(d.identificador).toBe("5700000001");
    expect(d.monto).toBe("78970.4");
    expect(d.fechaVencimiento).toBe("2026-06-09");
  });
});

describe("extraerDatosFactura — Edenor aviso de vencimiento (email real)", () => {
  // Aviso de vencimiento de Edenor (reenviado): la fecha viene ANTES del verbo
  // ("el 04/05/2026 vence tu factura"), y NO trae monto ni nº de cliente — solo
  // el domicilio. Lo único extraíble es la fecha; el resto queda null (→ revisión).
  const texto = `---------- Forwarded message ---------
    De: Edenor <notificaciones@edenor.com>
    Subject: Vencimiento de tu factura
    Vencimiento de tu factura
    Te informamos que el 04/05/2026 vence tu factura del domicilio en COLON
    AVDA 532010 E y se encuentra disponible en edenordigital.`;

  it("extrae la fecha de vencimiento aunque venga antes de «vence»", () => {
    const d = extraerDatosFactura(texto, "reenvia@example.com");
    expect(d.proveedor).toBe("EDENOR");
    expect(d.fechaVencimiento).toBe("2026-05-04");
    // este aviso no trae estos datos: deben quedar null (no inventar)
    expect(d.monto).toBeNull();
    expect(d.identificador).toBeNull();
  });
});

describe("extraerDatosFactura — casos límite", () => {
  it("remitente desconocido sin señales → todo null", () => {
    const d = extraerDatosFactura("Hola, ¿cómo estás?", "amigo@gmail.com");
    expect(d.proveedor).toBeNull();
    expect(d.identificador).toBeNull();
    expect(d.monto).toBeNull();
  });

  it("montos sin separador de miles", () => {
    const d = extraerDatosFactura(
      `EDENOR\nN° de cliente: 30-1234567-8\nVencimiento: 20/06/2026\nTotal a pagar: $980,25`,
      "x@edenor.com.ar",
    );
    expect(d.monto).toBe("980.25");
  });

  it("detecta proveedor por contenido aunque el remitente sea un reenvío", () => {
    const d = extraerDatosFactura(
      `EDENOR S.A.\nN° de cliente: 30-1234567-8\nVencimiento: 20/06/2026\nTotal a pagar: $ 100,00`,
      "reenvia@example.com", // reenviado a mano
    );
    expect(d.proveedor).toBe("EDENOR");
  });
});

describe("normalizarIdentificador", () => {
  it("ignora guiones, espacios y puntos para comparar", () => {
    expect(normalizarIdentificador("30-1234567-8")).toBe("3012345678");
    expect(normalizarIdentificador("0001 000111 222")).toBe("0001000111222");
    expect(normalizarIdentificador("123.456-7")).toBe("1234567");
  });
});

describe("extraerDatosFactura — Edenor, variantes reales 2026", () => {
  const de = "notificaciones@edenor.com";

  it("«número de cuenta: X, que vence el DD/MM/AAAA»: cuenta, fecha y domicilio", () => {
    const d = extraerDatosFactura(
      "Te informamos que ya está disponible tu factura de la calle BELGRANO 1450 | 1 | B | Ciudad Autonoma de Bs As | Barrio, número de cuenta: 7200000002, que vence el 01/07/2026. Accedé desde edenordigital.",
      de,
    );
    expect(d).toMatchObject({
      proveedor: "EDENOR",
      identificador: "7200000002",
      fechaVencimiento: "2026-07-01",
      monto: null,
    });
    expect(coincideDomicilio("Belgrano 1450 Piso 1 Dpto B", d.domicilio!)).toBe(true);
  });

  it("aviso sin cuenta: extrae fecha y domicilio", () => {
    const d = extraerDatosFactura(
      "Te informamos que el 28/12/2026 vence tu factura del domicilio en BELGRANO 14501 B y se encuentra disponible en edenordigital.",
      de,
    );
    expect(d).toMatchObject({ identificador: null, fechaVencimiento: "2026-12-28", domicilio: "BELGRANO 14501 B" });
  });

  it("aviso de pago: trae el importe con PUNTO decimal", () => {
    const d = extraerDatosFactura(
      "Te informamos que hemos registrado el pago de la cuenta 2500000003 con domicilio en COLON AVDA 5320 - 10 - E - Ciudad Autonoma de Bs As. Importe: $ 47273.89.",
      de,
    );
    expect(d).toMatchObject({ identificador: "2500000003", monto: "47273.89", fechaVencimiento: null });
  });
});

describe("coincideDomicilio — Edenor pega el número con el piso", () => {
  it.each([
    ["Belgrano 1450 Piso 1 Dpto B", "BELGRANO 14501 B"],
    ["Ciudad de Rosario 2100 3 C", "CIUDAD DE ROSARIO 21003 0C"],
    ["Ciudad de Rosario 2100 3 C", "CIUDAD DE ROSARIO 2100 3 0C - Ciudad Autonoma de Bs As"],
    ["Avenida Colón 5320", "COLON AVDA 532010 E"], // sin unidad cargada: alcanza calle y número
    ["Av. Colón 5320 10 E", "COLON AVDA 5320 - 10 - E - Ciudad Autonoma de Bs As"],
  ])("%s ≡ %s", (inmueble, aviso) => {
    expect(coincideDomicilio(inmueble, aviso)).toBe(true);
  });

  it.each([
    ["Belgrano 1450 Piso 1 Dpto B", "BELGRANO 14502 B"], // otro piso
    ["Belgrano 1450 Piso 1 Dpto B", "BELGRANO 1451 1 B"], // otro número
    ["Belgrano 1450 Piso 1 Dpto B", "MORENO 1450 1 B"], // otra calle
    ["Ciudad de Rosario 2100 3 C", "PEREZ JUAN DR 900 - -"],
    ["Sin número", "BELGRANO 14501 B"],
  ])("%s ≠ %s", (inmueble, aviso) => {
    expect(coincideDomicilio(inmueble, aviso)).toBe(false);
  });
});

describe("expensas — Administración con cupón (email real)", () => {
  const cupon = `Depto.: 10-E\nUF: 045\nCUPON DE PAGO\nEDIFICIO 123 - AV. COLON 5320\nPeríodo: 2026-05
    Saldo anterior \t$ 116.023,94\nGASTOS AYSA \t$ \t17.173,99
    Total 1º vto: 10/06/2026 \t$ 151.004,94\nTotal 2º vto: 16/06/2026 \t$ 155.000,00`;
  const cuerpo = `Fwd: 123 - Av. Colón 5320 - Expensas Mayo 2026 - UF 045
    - Primer vencimiento el 10/06/2026: *$ 151.004,94* - Segundo vencimiento el 16/06/2026: *$ 155.000,00*`;
  const esperado = {
    proveedor: "EXPENSAS",
    identificador: "123-045", // edificio-UF
    monto: "151004.94", // el del PRIMER vencimiento
    fechaVencimiento: "2026-06-10",
  };

  it("lee el cupón, aunque mencione AySA", () => {
    expect(extraerDatosFactura(cupon, "alguien@gmail.com")).toMatchObject(esperado);
  });

  it("lee el cuerpo del mail", () => {
    expect(extraerDatosFactura(cuerpo, "alguien@gmail.com")).toMatchObject(esperado);
  });

  it("con varios PDF elige el cupón y no el resumen del edificio", () => {
    const resumen = extraerDatosFactura(
      "EDENOR cuenta: 140.991 Vencimiento 10/06/2026 Total a pagar $ 999,00",
      "alguien@gmail.com",
    );
    const delCupon = extraerDatosFactura(cupon, "alguien@gmail.com");
    expect(elegirLectura([resumen, delCupon])).toBe(1);
  });
});

describe("elegirLectura", () => {
  const vacia = { proveedor: null, identificador: null, monto: null, fechaVencimiento: null, domicilio: null };
  const completa = { ...vacia, identificador: "1", monto: "1.00", fechaVencimiento: "2026-01-01" };
  it("la primera completa; si ninguna lo es, la primera", () => {
    expect(elegirLectura([vacia, completa])).toBe(1);
    expect(elegirLectura([vacia, vacia])).toBe(0);
  });
});
