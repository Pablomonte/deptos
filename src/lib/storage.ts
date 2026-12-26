// Storage privado de comprobantes/facturas en disco (volumen del host).
// Los archivos se sirven SOLO vía Route Handler autenticado, nunca públicos.
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export const MAX_BYTES_DEFAULT = 10 * 1024 * 1024; // 10 MB

/** Whitelist de tipos: la extensión en disco sale del MIME, nunca del nombre original. */
const EXT_POR_MIME: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/** Magic bytes: el contenido REAL debe coincidir con el MIME declarado
 *  (el File.type del navegador es declarativo, no confiable). */
const MAGIA: Record<string, (d: Buffer) => boolean> = {
  "application/pdf": (d) => d.subarray(0, 4).toString("latin1") === "%PDF",
  "image/jpeg": (d) => d[0] === 0xff && d[1] === 0xd8 && d[2] === 0xff,
  "image/png": (d) =>
    d.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  "image/webp": (d) =>
    d.subarray(0, 4).toString("latin1") === "RIFF" && d.subarray(8, 12).toString("latin1") === "WEBP",
};

export interface ArchivoGuardado {
  storagePath: string; // relativo al raíz de storage
  checksum: string; // sha256 hex
  tamanoBytes: number;
}

export async function guardarArchivo(opts: {
  data: Buffer;
  nombreOriginal: string; // solo metadato (lo persiste el caller en DB)
  mime: string;
  raiz: string;
  maxBytes?: number;
}): Promise<ArchivoGuardado> {
  const ext = EXT_POR_MIME[opts.mime];
  if (!ext) throw new Error(`Tipo MIME no permitido: ${opts.mime}`);
  if (opts.data.length === 0) throw new Error("El archivo está vacío");

  const maxBytes = opts.maxBytes ?? MAX_BYTES_DEFAULT;
  if (opts.data.length > maxBytes) {
    throw new Error(`El archivo excede el tamaño máximo (${maxBytes} bytes)`);
  }
  if (!MAGIA[opts.mime](opts.data)) {
    throw new Error(`El contenido del archivo no coincide con el tipo declarado (${opts.mime})`);
  }

  const checksum = createHash("sha256").update(opts.data).digest("hex");
  const ahora = new Date();
  const sub = `${ahora.getUTCFullYear()}/${String(ahora.getUTCMonth() + 1).padStart(2, "0")}`;
  const storagePath = `${sub}/${randomUUID()}.${ext}`;

  const abs = path.join(opts.raiz, storagePath);
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, opts.data);

  return { storagePath, checksum, tamanoBytes: opts.data.length };
}

export async function leerArchivo(opts: { raiz: string; storagePath: string }): Promise<Buffer> {
  const raizAbs = path.resolve(opts.raiz);
  const abs = path.resolve(raizAbs, opts.storagePath);
  if (!abs.startsWith(raizAbs + path.sep)) {
    throw new Error("storagePath inválido (path traversal)");
  }
  return readFile(abs);
}
