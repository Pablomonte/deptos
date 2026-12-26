// Notificadores reales, construidos desde env. Solo se habilitan los canales
// con configuración completa; el resto de las alertas queda PENDIENTE.
import nodemailer from "nodemailer";
import type { CanalAlerta } from "@/generated/prisma/client";
import type { Notificador } from "@/domain/alertas";

export function crearNotificadores(): Partial<Record<CanalAlerta, Notificador>> {
  const notificadores: Partial<Record<CanalAlerta, Notificador>> = {};

  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, ALERT_EMAIL_TO } = process.env;
  if (SMTP_HOST && ALERT_EMAIL_TO) {
    const transport = nodemailer.createTransport({
      host: SMTP_HOST,
      port: Number(SMTP_PORT ?? 587),
      secure: Number(SMTP_PORT) === 465,
      auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
    });
    notificadores.EMAIL = async (mensaje) => {
      await transport.sendMail({
        from: SMTP_USER ?? "deptos@localhost",
        to: ALERT_EMAIL_TO,
        subject: `Deptos — ${mensaje.slice(0, 80)}`,
        text: mensaje,
      });
    };
  }

  const { TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID } = process.env;
  if (TELEGRAM_BOT_TOKEN && TELEGRAM_CHAT_ID) {
    notificadores.TELEGRAM = async (mensaje) => {
      const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text: mensaje }),
      });
      if (!res.ok) {
        throw new Error(`Telegram ${res.status}: ${await res.text()}`);
      }
    };
  }

  return notificadores;
}

/** Canales habilitados según la config presente (para generar solo lo enviable). */
export function canalesHabilitados(): CanalAlerta[] {
  return Object.keys(crearNotificadores()) as CanalAlerta[];
}
