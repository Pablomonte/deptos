/** Fecha de hoy (YYYY-MM-DD) en la zona horaria de negocio. */
export function hoyISO(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
  }).format(new Date());
}
