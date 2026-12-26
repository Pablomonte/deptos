// Conversión en el borde dominio ↔ Prisma (@db.Date ≡ medianoche UTC).
// El dominio trabaja solo con ISO date strings (YYYY-MM-DD).

export const toIso = (d: Date): string => d.toISOString().slice(0, 10);

export const toDate = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);

export const addDays = (iso: string, n: number): string => {
  const d = toDate(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return toIso(d);
};
