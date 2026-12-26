// Crea la DB de test si no existe y le aplica las migraciones antes de la suite.
import "dotenv/config";
import { execSync } from "node:child_process";
import { Client } from "pg";
import { testDbUrl } from "./db-url";

export default async function setup() {
  const url = testDbUrl();
  const dbName = new URL(url).pathname.slice(1);

  const admin = new Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  try {
    const exists = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
    if (exists.rowCount === 0) {
      await admin.query(`CREATE DATABASE "${dbName}"`);
    }
  } finally {
    await admin.end();
  }

  execSync("npx prisma migrate deploy", {
    env: { ...process.env, DATABASE_URL: url },
    stdio: "pipe",
  });
}
