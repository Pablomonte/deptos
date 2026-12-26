// SPEC: storage privado de comprobantes/facturas.
// Reglas (plan auditado):
// - Validación de MIME (solo PDF/JPEG/PNG/WebP) y tamaño máximo en el upload.
// - checksum sha256 calculado al guardar.
// - El nombre en disco NUNCA es el original (aleatorio + extensión por MIME);
//   el original se conserva solo como metadato en DB.
// - storagePath relativo al raíz de storage; la lectura rechaza path traversal.
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { guardarArchivo, leerArchivo, MAX_BYTES_DEFAULT } from "@/lib/storage";

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "deptos-storage-"));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

const pdf = Buffer.from("%PDF-1.4 contenido de prueba");

describe("guardarArchivo", () => {
  it("guarda un PDF y devuelve checksum sha256 + path relativo + tamaño", async () => {
    const res = await guardarArchivo({
      data: pdf,
      nombreOriginal: "factura edenor junio.pdf",
      mime: "application/pdf",
      raiz: dir,
    });

    expect(res.checksum).toBe(createHash("sha256").update(pdf).digest("hex"));
    expect(res.tamanoBytes).toBe(pdf.length);
    expect(res.storagePath.endsWith(".pdf")).toBe(true);
    expect(path.isAbsolute(res.storagePath)).toBe(false);
    // el nombre original no aparece en el path de disco
    expect(res.storagePath).not.toContain("factura");
  });

  it("el contenido se relee idéntico", async () => {
    const res = await guardarArchivo({
      data: pdf,
      nombreOriginal: "x.pdf",
      mime: "application/pdf",
      raiz: dir,
    });
    const releido = await leerArchivo({ raiz: dir, storagePath: res.storagePath });
    expect(Buffer.compare(releido, pdf)).toBe(0);
  });

  it("rechaza MIME no permitido", async () => {
    await expect(
      guardarArchivo({
        data: Buffer.from("MZ..."),
        nombreOriginal: "malware.exe",
        mime: "application/x-msdownload",
        raiz: dir,
      }),
    ).rejects.toThrow(/mime|tipo/i);
  });

  it("rechaza archivos que exceden el tamaño máximo", async () => {
    await expect(
      guardarArchivo({
        data: Buffer.alloc(11),
        nombreOriginal: "grande.pdf",
        mime: "application/pdf",
        raiz: dir,
        maxBytes: 10,
      }),
    ).rejects.toThrow(/tama|excede/i);
  });

  it("rechaza contenido que no coincide con el MIME declarado (magic bytes)", async () => {
    // dice ser PDF pero el contenido es otra cosa
    await expect(
      guardarArchivo({
        data: Buffer.from("MZ\x90\x00 ejecutable disfrazado"),
        nombreOriginal: "factura.pdf",
        mime: "application/pdf",
        raiz: dir,
      }),
    ).rejects.toThrow(/contenido|coincide/i);

    // dice ser PNG pero es un PDF
    await expect(
      guardarArchivo({
        data: pdf,
        nombreOriginal: "foto.png",
        mime: "image/png",
        raiz: dir,
      }),
    ).rejects.toThrow(/contenido|coincide/i);
  });

  it("acepta JPEG/PNG/WebP reales por contenido", async () => {
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16)]);
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(16),
    ]);
    const webp = Buffer.concat([
      Buffer.from("RIFF"),
      Buffer.alloc(4),
      Buffer.from("WEBP"),
      Buffer.alloc(8),
    ]);

    await expect(
      guardarArchivo({ data: jpeg, nombreOriginal: "a.jpg", mime: "image/jpeg", raiz: dir }),
    ).resolves.toBeTruthy();
    await expect(
      guardarArchivo({ data: png, nombreOriginal: "a.png", mime: "image/png", raiz: dir }),
    ).resolves.toBeTruthy();
    await expect(
      guardarArchivo({ data: webp, nombreOriginal: "a.webp", mime: "image/webp", raiz: dir }),
    ).resolves.toBeTruthy();
  });

  it("rechaza archivos vacíos", async () => {
    await expect(
      guardarArchivo({
        data: Buffer.alloc(0),
        nombreOriginal: "vacio.pdf",
        mime: "application/pdf",
        raiz: dir,
      }),
    ).rejects.toThrow(/vac/i);
  });

  it("tiene un máximo por defecto razonable (≥ 5MB)", () => {
    expect(MAX_BYTES_DEFAULT).toBeGreaterThanOrEqual(5 * 1024 * 1024);
  });
});

describe("leerArchivo", () => {
  it("rechaza path traversal", async () => {
    await expect(
      leerArchivo({ raiz: dir, storagePath: "../../../etc/passwd" }),
    ).rejects.toThrow(/inv[aá]lido|traversal/i);
  });
});
