/**
 * Locks that say who's in charge of a database.
 *
 *   await holdLock(url, key)   hosted: resolves once this process holds the lock (a Postgres
 *                              session advisory lock, on its own connection). The next server
 *                              gets it once this one is gone. In-process databases: at once
 *   claimFolder(dir)           your own machine: two processes opening one PGlite folder would
 *                              corrupt it, so the second is refused while the first is alive
 *
 * Uses:    pg
 * Used by: client.ts (claimFolder), apps/server index.ts (holdLock: who picks up what a restart cut off)
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import pg from "pg"
import { MEMORY } from "./client.ts"

/** How long to wait before asking again when Postgres can't be reached. */
const AGAIN_MS = 5000

export async function holdLock(url: string | undefined, key: number): Promise<void> {
  if (url === undefined || url === MEMORY) {
    return
  }
  while (!(await take(url, key))) {
    await new Promise((done) => setTimeout(done, AGAIN_MS))
  }
}

/** One try: true once the lock is held, false when Postgres couldn't be reached. */
async function take(url: string, key: number): Promise<boolean> {
  const client = new pg.Client({ connectionString: url, keepAlive: true })
  let held = false
  const lost = () => {
    if (!held) {
      return
    }
    // The lock went with its connection: ask again on a new one.
    held = false
    client.end().catch(() => undefined)
    holdLock(url, key).catch((error) => console.error("Database: couldn't take the server lock again", error))
  }
  client.on("error", lost)
  client.on("end", lost)
  try {
    await client.connect()
    // Waits here while another process holds it.
    await client.query("select pg_advisory_lock($1)", [key])
    held = true
    return true
  } catch (error) {
    console.error(`Database: couldn't take the server lock, trying again in ${AGAIN_MS / 1000}s`, error)
    await client.end().catch(() => undefined)
    return false
  }
}

/** Marks the folder as this process's, or throws if another live process has it. */
export function claimFolder(dir: string): void {
  const file = resolve(dir, "postgres.pid")
  if (existsSync(file)) {
    const owner = Number(readFileSync(file, "utf8"))
    if (owner !== process.pid && isAlive(owner)) {
      throw new Error(
        `The database in ${dir} is already open in another process (${owner}). Stop that one first, ` +
          `or delete ${file} if it isn't this app.`,
      )
    }
  }
  writeFileSync(file, String(process.pid))
  process.once("exit", () => rmSync(file, { force: true }))
}

function isAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false
  }
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
