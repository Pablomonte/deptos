// Upload de comprobantes (multipart). Route Handler, no Server Action:
// control de tamaño/streaming y validación MIME en el borde.
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { adjuntarComprobanteAPago } from "@/domain/comprobantes";
import { prisma } from "@/lib/db";
import { guardarArchivo } from "@/lib/storage";

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return new NextResponse("No autorizado", { status: 401 });

  const form = await req.formData();
  const archivo = form.get("archivo");
  const pagoId = form.get("pagoId");

  if (!(archivo instanceof File) || typeof pagoId !== "string" || !pagoId) {
    return new NextResponse("Falta archivo o pagoId", { status: 400 });
  }

  try {
    const guardado = await guardarArchivo({
      data: Buffer.from(await archivo.arrayBuffer()),
      nombreOriginal: archivo.name,
      mime: archivo.type,
      raiz: process.env.STORAGE_DIR ?? "./storage",
    });

    await adjuntarComprobanteAPago(prisma, {
      pagoId,
      archivo: {
        nombreOriginal: archivo.name,
        mime: archivo.type,
        ...guardado,
      },
    });
  } catch (e) {
    return new NextResponse(e instanceof Error ? e.message : "Error", { status: 400 });
  }

  return NextResponse.redirect(new URL("/vencimientos", req.url), 303);
}
