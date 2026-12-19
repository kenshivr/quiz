import type { Db } from "./client.js";

const queues = new WeakMap<Db, Promise<unknown>>();

/**
 * Runs database writes one at a time per database.
 *
 * SQLite allows a single writer, and libSQL starts a transaction with a
 * synchronous native call. If another write is already in flight, that call
 * fails with SQLITE_BUSY immediately (a busy timeout would instead freeze the
 * whole event loop, including the write we are waiting for). Queuing writes
 * in this process avoids both.
 */
export function serializeWrite<T>(db: Db, work: () => Promise<T>): Promise<T> {
  const previous = queues.get(db) ?? Promise.resolve();
  const result = previous.then(work);
  queues.set(db, result.catch(() => undefined));
  return result;
}
