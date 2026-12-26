// Lectura de la casilla dedicada por IMAP (Gmail: requiere App Password).
// Los mensajes se marcan \Seen SOLO después de procesarse OK: un fallo
// transitorio los deja sin leer y se reintentan en la próxima corrida.
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import type { PrismaClient } from "@/generated/prisma/client";
import { htmlATexto } from "@/domain/extractores";
import { procesarEmail, type EmailEntrante } from "@/domain/ingesta";

function configurada(): boolean {
  return Boolean(process.env.IMAP_USER && process.env.IMAP_PASS);
}

function crearCliente(): ImapFlow {
  return new ImapFlow({
    host: process.env.IMAP_HOST ?? "imap.gmail.com",
    port: Number(process.env.IMAP_PORT ?? 993),
    secure: true,
    auth: { user: process.env.IMAP_USER!, pass: process.env.IMAP_PASS! },
    logger: false,
  });
}

export interface ResultadoCasilla {
  procesados: number;
  revision: number;
  errores: number;
  configurada: boolean;
}

export async function revisarCasilla(
  prisma: PrismaClient,
  opts: { storageRaiz: string },
): Promise<ResultadoCasilla> {
  if (!configurada()) return { procesados: 0, revision: 0, errores: 0, configurada: false };

  const res: ResultadoCasilla = { procesados: 0, revision: 0, errores: 0, configurada: true };
  const cliente = crearCliente();
  await cliente.connect();

  try {
    const lock = await cliente.getMailboxLock("INBOX");
    try {
      const noLeidos = await cliente.search({ seen: false });
      if (!noLeidos || noLeidos.length === 0) return res;

      for (const uid of noLeidos) {
        try {
          const msg = await cliente.fetchOne(String(uid), { source: true });
          if (!msg || !msg.source) continue;
          const parsed = await simpleParser(msg.source);

          const email: EmailEntrante = {
            messageId: parsed.messageId ?? `imap-uid-${process.env.IMAP_USER}-${uid}`,
            remitente: parsed.from?.value?.[0]?.address ?? "",
            asunto: parsed.subject ?? "",
            fecha: parsed.date ?? new Date(),
            // Cuerpo: text/plain + el texto visible del HTML (las utilities
            // suelen poner los datos SOLO en la parte HTML).
            cuerpo: [parsed.text ?? "", typeof parsed.html === "string" ? htmlATexto(parsed.html) : ""]
              .join("\n")
              .trim(),
            adjuntos: (parsed.attachments ?? []).map((a) => ({
              nombre: a.filename ?? "adjunto",
              mime: a.contentType,
              data: a.content,
            })),
          };

          const resultado = await procesarEmail(prisma, email, { storageRaiz: opts.storageRaiz });
          if (resultado.estado === "PROCESADO") res.procesados++;
          if (resultado.estado === "REVISION") res.revision++;

          await cliente.messageFlagsAdd(String(uid), ["\\Seen"]);
        } catch (e) {
          res.errores++;
          console.error(`[casilla] error procesando uid ${uid}:`, e);
        }
      }
    } finally {
      lock.release();
    }
  } finally {
    await cliente.logout().catch(() => {});
  }

  return res;
}
