import { createDb, type Db } from "./client";
import type { EnvGetter } from "../mail";

let instance: Db | undefined;

/**
 * Process-wide database client for the application role (`mochi_app`, RLS applies).
 * Pass Qwik's `requestEvent.env`. Server code only.
 */
export function getDb(env: EnvGetter): Db {
  if (!instance) {
    const url = env.get("DATABASE_URL");
    if (!url) throw new Error("DATABASE_URL is not set (see .env.example)");
    instance = createDb(url).db;
  }
  return instance;
}
