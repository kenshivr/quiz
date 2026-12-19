import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import * as schema from "./schema.js";

export type Db = Awaited<ReturnType<typeof createDb>>;

/**
 * Opens the database and applies pending migrations from ./drizzle (relative
 * to the working directory), so running the app needs no manual migration
 * step. libSQL enforces foreign keys by default, so no PRAGMA is needed.
 */
export async function createDb(url: string) {
  if (url.startsWith("file:")) {
    mkdirSync(dirname(url.slice("file:".length)), { recursive: true });
  }

  const db = drizzle(createClient({ url }), { schema });
  await migrate(db, { migrationsFolder: "drizzle" });
  return db;
}
