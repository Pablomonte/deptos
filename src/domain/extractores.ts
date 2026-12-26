// Extractores LOCALES de facturas (regla del plan: parser local primero,
// LLM solo como fallback). Funciones puras sobre texto ya extraído del PDF.
// Formatos argentinos: $ 48.200,50 · fechas DD/MM/AAAA.
import type { Proveedor } from "@/generated/prisma/client";

export interface DatosExtraidos {
  proveedor: Proveedor | null;
  identificador: string | null;
  monto: string | null; // normalizado: "48200.50"
  fechaVencimiento: string | null; // ISO YYYY-MM-DD
  /** Tal como lo escribe el proveedor; se compara con coincideDomicilio. */
  domicilio: string | null;
}

/** Para comparar identificadores sin importar guiones/espacios/puntos. */
export const normalizarIdentificador = (s: string): string => s.replace(/[^0-9a-z]/gi, "");

const SENIALES: [Proveedor, RegExp][] = [
  ["EDENOR", /edenor/i],
  ["EDESUR", /edesur/i],
  ["AYSA", /aysa|agua y saneamientos/i],
  ["METROGAS", /metrogas/i],
  ["ABL_AGIP", /agip|inmobiliario\s*\/?\s*abl/i],
];

function detectarProveedor(texto: string, remitente: string): Proveedor | null {
  for (const [proveedor, re] of SENIALES) {
    if (re.test(remitente)) return proveedor;
  }
  for (const [proveedor, re] of SENIALES) {
    if (re.test(texto)) return proveedor;
  }
  return null;
}

const PATRONES_IDENTIFICADOR = [
  /n[°º]?\s*de\s*cliente[:\s]+([0-9][\d\-. ]*\d|\d)/i,
  /n[úu]mero\s*de\s*cliente[:\s]+([0-9][\d\-. ]*\d|\d)/i,
  /n[úu]mero\s*de\s*cuenta[:\s]+([0-9][\d\-. ]*\d|\d)/i,
  /partida[:\s]+([0-9][\d\-. ]*\d|\d)/i,
  /cuenta[:\s]+([0-9][\d\-. ]*\d|\d)/i,
];

function extraerIdentificador(texto: string): string | null {
  for (const re of PATRONES_IDENTIFICADOR) {
    const m = re.exec(texto);
    if (m) return m[1].trim();
  }
  return null;
}

/** "$ 48.200,50" → "48200.50"; "$980,25" → "980.25"; "1.234" → "1234". */
function normalizarMonto(crudo: string): string {
  const limpio = crudo.trim();
  if (limpio.includes(",")) return limpio.replace(/\./g, "").replace(",", ".");
  // "47273.89" (avisos de pago de Edenor): un único punto con 1-2 dígitos es decimal
  if (/^\d+\.\d{1,2}$/.test(limpio)) return limpio;
  // sin coma decimal: los puntos son separadores de miles
  return limpio.replace(/\./g, "");
}

/** Monto y fecha ADYACENTES ("$ 10.856,28 16/06/2026"): layout tipo Metrogas,
 *  donde los rótulos TOTAL/VENCIMIENTO son imágenes pero los valores son texto. */
function extraerMontoFechaAdyacentes(texto: string): { monto: string; fecha: string } | null {
  const m = /\$\s*([\d.,]+)\s+(\d{2})\/(\d{2})\/(\d{4})/.exec(texto);
  if (!m) return null;
  const [, monto, dd, mm, aaaa] = m;
  return { monto: normalizarMonto(monto), fecha: `${aaaa}-${mm}-${dd}` };
}

function extraerMonto(texto: string): string | null {
  // Tolera asteriscos: mailparser convierte <b>negritas</b> en *asteriscos*
  // cuando el email se reenvía como texto plano.
  const m = /total\s*a\s*pagar[*:\s]*\$?\s*([\d.,]+)/i.exec(texto);
  if (m) return normalizarMonto(m[1]);
  // Aviso de pago de Edenor: es el único mail suyo que trae el importe.
  const pago = /registrado\s+el\s+pago[\s\S]*?importe:\s*\$\s*(\d[\d.,]*\d)/i.exec(texto);
  if (pago) return normalizarMonto(pago[1]);
  return extraerMontoFechaAdyacentes(texto)?.monto ?? null;
}

function extraerVencimiento(texto: string): string | null {
  // Rótulo seguido de fecha: "Vencimiento: 25/06/2026", "1er Vencimiento 25/06/2026".
  const etiqueta = /venc[a-záéíóú]*[.:]?\s*(?:de\s*)?[:\s]*(\d{2})\/(\d{2})\/(\d{4})/i.exec(texto);
  if (etiqueta) {
    const [, dd, mm, aaaa] = etiqueta;
    return `${aaaa}-${mm}-${dd}`;
  }
  // Aviso de Edenor: la fecha va ANTES del verbo ("el 04/05/2026 vence tu factura").
  // o después ("que vence el 01/07/2026").
  const previa =
    /(\d{2})\/(\d{2})\/(\d{4})\s+vence/i.exec(texto) ??
    /vence\s+el\s+(\d{2})\/(\d{2})\/(\d{4})/i.exec(texto);
  if (previa) {
    const [, dd, mm, aaaa] = previa;
    return `${aaaa}-${mm}-${dd}`;
  }
  return extraerMontoFechaAdyacentes(texto)?.fecha ?? null;
}

/** Domicilio en los avisos de Edenor (a veces es lo único que identifica la cuenta). */
function extraerDomicilio(texto: string): string | null {
  const m =
    /(?:domicilio\s+en|factura\s+de\s+la\s+calle)\s+([\s\S]{3,120}?)\s*(?:y\s+se\s+encuentra|,\s*n[úu]mero\s+de\s+cuenta|\.\s*importe)/i.exec(
      texto,
    );
  return m ? m[1].replace(/\s+/g, " ").trim() : null;
}

const PALABRAS_GENERICAS = new Set(
  "av avda avenida calle dr de del la las los gral general".split(" "),
);

function partesDomicilio(domicilio: string) {
  const limpio = domicilio
    .replace(/[-|,\s]*ciudad\s+aut[oó]noma[\s\S]*$/i, "") // "- Ciudad Autonoma de Bs As …"
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const m = /^([^\d]*)(\d+)([\s\S]*)$/.exec(limpio);
  if (!m) return null;
  const calle = (m[1].match(/[a-z]+/g) ?? []).filter((p) => !PALABRAS_GENERICAS.has(p));
  return { calle: calle.sort().join(" "), numero: m[2], resto: m[3] };
}

/** "Piso 3 Dpto C", "3 0C" y "- 3 - C" → "3c". */
const normalizarUnidad = (s: string): string =>
  s
    .replace(/\b(piso|dpto|depto|departamento|unidad)\b/g, "")
    .replace(/[^a-z0-9]/g, "")
    .replace(/0+(?=[a-z])/g, "");

/**
 * ¿El domicilio del aviso es el del inmueble? Edenor pega el número con el piso
 * ("BELGRANO 14501 B" = Belgrano 1450, 1 B), así que se parte según el número del
 * inmueble. Si el inmueble tiene unidad cargada, tiene que coincidir también.
 */
export function coincideDomicilio(delInmueble: string, delAviso: string): boolean {
  const propio = partesDomicilio(delInmueble);
  const aviso = partesDomicilio(delAviso);
  if (!propio || !aviso || !propio.calle || propio.calle !== aviso.calle) return false;
  if (!aviso.numero.startsWith(propio.numero)) return false;
  const unidad = normalizarUnidad(propio.resto);
  const unidadAviso = normalizarUnidad(aviso.numero.slice(propio.numero.length) + aviso.resto);
  return unidad === "" || unidad === unidadAviso;
}

/**
 * Expensas con cupón de pago (formato octavo-piso): cuenta = "<edificio>-<UF>",
 * importe y fecha del PRIMER vencimiento. Sirve para el cupón PDF y para el
 * cuerpo del mail. Va antes que el resto: el texto menciona AySA, Edenor, etc.
 */
function extraerExpensas(texto: string): DatosExtraidos | null {
  const vto =
    /(?:total\s*1\s*[º°o]?\s*vto|primer\s+vencimiento\s+el)[:\s]*(\d{2})\/(\d{2})\/(\d{4})[:\s*]*\$\s*(\d[\d.,]*\d)/i.exec(
      texto,
    );
  if (!vto) return null;
  const asunto = /\b(\d+)\s*-\s*[^\n]{3,80}?-\s*expensas\b[^\n]*?\bUF\s*(\d+)/i.exec(texto);
  const edificio = asunto?.[1] ?? /edificio\s+(\d+)/i.exec(texto)?.[1];
  const uf = asunto?.[2] ?? /\bUF:\s*(\d+)/i.exec(texto)?.[1];
  if (!edificio || !uf) return null;
  const [, dd, mm, aaaa, monto] = vto;
  return {
    proveedor: "EXPENSAS",
    identificador: `${edificio}-${uf}`,
    monto: normalizarMonto(monto),
    fechaVencimiento: `${aaaa}-${mm}-${dd}`,
    domicilio: null,
  };
}

export const lecturaCompleta = (d: DatosExtraidos): boolean =>
  Boolean(d.identificador && d.monto && d.fechaVencimiento);

/**
 * Índice de la mejor lectura cuando hay varias fuentes (PDFs, cuerpo): un cupón
 * de expensas gana siempre (el resumen del edificio trae facturas AJENAS);
 * si no, la primera completa; si no, la primera.
 */
export function elegirLectura(lecturas: DatosExtraidos[]): number {
  const expensas = lecturas.findIndex((d) => d.proveedor === "EXPENSAS" && lecturaCompleta(d));
  if (expensas >= 0) return expensas;
  return Math.max(0, lecturas.findIndex(lecturaCompleta));
}

export function extraerDatosFactura(texto: string, remitente: string): DatosExtraidos {
  const expensas = extraerExpensas(texto);
  if (expensas) return expensas;
  return {
    proveedor: detectarProveedor(texto, remitente),
    identificador: extraerIdentificador(texto),
    monto: extraerMonto(texto),
    fechaVencimiento: extraerVencimiento(texto),
    domicilio: extraerDomicilio(texto),
  };
}

// --- HTML → texto (los emails de utilities traen los datos en la parte HTML) ---

const ENTIDADES: Record<string, string> = {
  nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'",
  aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú",
  Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú",
  ntilde: "ñ", Ntilde: "Ñ", uuml: "ü", Uuml: "Ü",
  iexcl: "¡", iquest: "¿", deg: "°", ordm: "º", ordf: "ª", sup3: "³",
};

export function htmlATexto(html: string): string {
  return html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&([a-zA-Z]+);/g, (todo, nombre) => ENTIDADES[nombre] ?? todo)
    .replace(/\s+/g, " ")
    .trim();
}
