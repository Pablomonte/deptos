// PDF de una ingesta en REVISION (todavía sin Archivo): se sirve desde el
// storagePath guardado en el payload. Autenticado, como todo el storage.
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { leerArchivo } from "@/lib/storage";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return new NextResponse("No autorizado", { status: 401 });

  const { id } = await ctx.params;
  const ingesta = await prisma.emailIngesta.findUnique({ where: { id } });
  const payload = (ingesta?.payload ?? {}) as Record<string, unknown>;
  if (!ingesta || typeof payload.storagePath !== "string") {
    return new NextResponse("No existe", { status: 404 });
  }

  const data = await leerArchivo({
    raiz: process.env.STORAGE_DIR ?? "./storage",
    storagePath: payload.storagePath,
  });

  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${encodeURIComponent(String(payload.nombreOriginal ?? "factura.pdf"))}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
