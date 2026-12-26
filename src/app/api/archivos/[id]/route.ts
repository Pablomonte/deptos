// Descarga autenticada de archivos: el storage es privado, nunca se sirve directo.
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { leerArchivo } from "@/lib/storage";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return new NextResponse("No autorizado", { status: 401 });

  const { id } = await ctx.params;
  const archivo = await prisma.archivo.findUnique({ where: { id } });
  if (!archivo) return new NextResponse("No existe", { status: 404 });

  const data = await leerArchivo({
    raiz: process.env.STORAGE_DIR ?? "./storage",
    storagePath: archivo.storagePath,
  });

  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": archivo.mime,
      "Content-Disposition": `inline; filename="${encodeURIComponent(archivo.nombreOriginal)}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
