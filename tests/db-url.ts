/// URL de la DB de test: misma instancia que dev, base `<nombre>_test`.
/// Derivación determinística para que global-setup y workers coincidan sin pasar env.
export function testDbUrl(): string {
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error("DATABASE_URL no definida (¿falta .env?)");
  const url = new URL(base);
  url.pathname = `${url.pathname}_test`;
  return url.toString();
}
