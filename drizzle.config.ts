import { defineConfig } from "drizzle-kit";
import { existsSync } from "node:fs";

// what is already in the environment wins over the file
if (existsSync(".env")) process.loadEnvFile();

// Migrations run as the schema owner (`mochi_owner`), never as `mochi_app`.
// `drizzle-kit generate` needs no connection, so the credentials are optional here.
const url = process.env.DATABASE_URL_MIGRATOR;

export default defineConfig({
  dialect: "postgresql",
  schema: "./drizzle/schema.ts",
  out: "./drizzle/migrations",
  dbCredentials: url ? { url } : undefined,
});
