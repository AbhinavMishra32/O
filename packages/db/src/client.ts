import { mkdirSync } from "node:fs"
import { resolve } from "node:path"
import Database from "better-sqlite3"
import { drizzle } from "drizzle-orm/better-sqlite3"
import { migrate } from "drizzle-orm/better-sqlite3/migrator"
import * as schema from "./schema/index.ts"

export type DB = ReturnType<typeof openDb>

/** Opens (and migrates) the SQLite database inside `dataDir`. */
export function openDb(dataDir: string) {
  mkdirSync(dataDir, { recursive: true })
  const sqlite = new Database(resolve(dataDir, "data.db"))
  sqlite.pragma("journal_mode = WAL")
  sqlite.pragma("foreign_keys = ON")
  const db = drizzle(sqlite, { schema })
  // solves migrations automatically too, its put in the drizzle folder in a level above this file
  migrate(db, { migrationsFolder: resolve(import.meta.dirname, "../drizzle") })
  return db
}
