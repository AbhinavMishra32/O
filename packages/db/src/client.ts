/**
 * Opens the database: Postgres, wherever it runs.
 *
 *   openDb({ url })              a Postgres server: hosting
 *   openDb({ dataDir })          Postgres inside this process (PGlite), kept in dataDir/postgres: your own machine
 *   openDb({ url: "memory:" })   the same, in memory: the tests
 *
 * Each brings its tables up to date first (../drizzle). The queries are the
 * same everywhere, and every one is awaited.
 *
 * Inside `db.transaction(async (tx) => …)` use only `tx`: PGlite has one
 * connection, so a query on `db` in there would wait for itself forever.
 *
 * Uses:    @electric-sql/pglite, pg, drizzle-orm, lock.ts
 * Used by: core (createCore)
 */
import { mkdirSync } from "node:fs"
import { resolve } from "node:path"
import { PGlite } from "@electric-sql/pglite"
import type { ExtractTablesWithRelations } from "drizzle-orm"
import { drizzle as nodePostgres } from "drizzle-orm/node-postgres"
import { migrate as migrateNodePostgres } from "drizzle-orm/node-postgres/migrator"
import type { PgDatabase, PgQueryResultHKT, PgTransaction } from "drizzle-orm/pg-core"
import { drizzle as pglite } from "drizzle-orm/pglite"
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator"
import pg from "pg"
import { claimFolder } from "./lock.ts"
import * as schema from "./schema/index.ts"

/** The database, whichever Postgres it's in. */
export type DB = PgDatabase<PgQueryResultHKT, typeof schema>

/** A transaction on it: the same queries, committed together. */
export type Tx = PgTransaction<PgQueryResultHKT, typeof schema, ExtractTablesWithRelations<typeof schema>>

/** The URL for a database in memory, gone when the process ends. */
export const MEMORY = "memory:"

const MIGRATIONS = resolve(import.meta.dirname, "../drizzle")

export async function openDb(options: { url?: string; dataDir?: string }): Promise<DB> {
  if (options.url === MEMORY) {
    return openInMemory()
  }
  if (options.url !== undefined) {
    return openServer(options.url)
  }
  if (options.dataDir === undefined) {
    throw new Error("openDb needs a url or a dataDir.")
  }
  const dir = resolve(options.dataDir, "postgres")
  mkdirSync(dir, { recursive: true })
  // Beside the folder, not in it: everything in there is Postgres's.
  claimFolder(options.dataDir)
  const db = pglite(new PGlite(dir), { schema })
  await migratePglite(db, { migrationsFolder: MIGRATIONS })
  return db as unknown as DB
}

/** Encryption and the rest come from the URL (`?sslmode=require`). */
async function openServer(url: string): Promise<DB> {
  // Migrations may rewrite a big table, so they get a connection without the pool's query_timeout.
  const migrator = new pg.Client({ connectionString: url })
  // Without a listener, a dropped connection would end the process; the migration it was running fails anyway.
  migrator.on("error", (error) => console.error("Database: the migrations' connection failed", error))
  await migrator.connect()
  try {
    await migrateNodePostgres(nodePostgres(migrator, { schema }), { migrationsFolder: MIGRATIONS })
  } finally {
    await migrator.end()
  }

  const pool = new pg.Pool({
    connectionString: url,
    max: 15,
    // A connection the network silently dropped would otherwise hold up whoever waits on it for many minutes.
    keepAlive: true,
    connectionTimeoutMillis: 10_000,
    query_timeout: 30_000,
  })
  pool.on("error", (error) => console.error("Database: an idle connection failed", error))
  // The pool stops listening while a connection is checked out (a transaction), so one the server drops then
  // would end the process. Its query fails and the pool opens another.
  pool.on("connect", (client) => {
    client.on("error", (error) => console.error("Database: a connection in use failed", error.message))
  })
  return nodePostgres(pool, { schema }) as unknown as DB
}

// --- In memory, for the tests -------------------------------------------------

/** One empty, migrated database; each test gets a copy (migrating takes a second, copying a moment). */
let migrated: Promise<PGlite> | undefined

/** The copies not closed yet: each is a whole Postgres in memory. */
const copies = new Set<PGlite>()

async function openInMemory(): Promise<DB> {
  migrated ??= migratedInMemory()
  const copy = (await (await migrated).clone()) as PGlite
  copies.add(copy)
  return pglite(copy, { schema }) as unknown as DB
}

async function migratedInMemory(): Promise<PGlite> {
  const client = new PGlite()
  await migratePglite(pglite(client, { schema }), { migrationsFolder: MIGRATIONS })
  return client
}

/** Frees every in-memory database handed out so far: called when a test file is done. */
export async function closeMemoryDbs(): Promise<void> {
  const open = [...copies]
  copies.clear()
  await Promise.all(open.map((copy) => copy.close().catch(() => undefined)))
}
