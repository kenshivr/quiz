import { createDb } from "../../src/db/client.js";

/**
 * A fresh, migrated in-memory database per call. @libsql/client 0.18 keeps a
 * single connection for ":memory:" and a transaction borrows it, so data is
 * not lost inside transaction() (checked on the installed version).
 * A file database was avoided: on Windows its closed file stays locked and
 * cannot be deleted during the test run.
 */
export async function createTestDb() {
  const db = await createDb(":memory:");
  return { db, cleanup: () => db.$client.close() };
}
