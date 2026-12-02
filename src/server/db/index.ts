import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import path from "node:path";
import * as schema from "./schema";

export type DB = BetterSQLite3Database<typeof schema>;

declare global {
  // eslint-disable-next-line no-var
  var __klasDb: { db: DB; sqlite: Database.Database } | undefined;
}

function open(): { db: DB; sqlite: Database.Database } {
  const file = process.env.DATABASE_PATH ?? path.join(process.cwd(), "data", "klas.db");
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  const db = drizzle(sqlite, { schema });
  if (file === ":memory:" || process.env.KLAS_AUTO_MIGRATE !== "0") {
    migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  }
  return { db, sqlite };
}

const conn = globalThis.__klasDb ?? open();
if (process.env.NODE_ENV !== "production") globalThis.__klasDb = conn;

export const db = conn.db;
export const sqlite = conn.sqlite;
export { schema };
