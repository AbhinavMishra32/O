/** Shared setup for core tests: a fresh Postgres in memory, with two users. */
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { MEMORY, schema } from "@app/db"
import { createCore } from "../src/index.ts"

export const TEST_SECRET_KEY = "test-secret-key-that-is-long-enough-123"

export async function createTestCore() {
  const dataDir = mkdtempSync(join(tmpdir(), "core-test-"))
  const core = await createCore({ dataDir, databaseUrl: MEMORY, secretKey: TEST_SECRET_KEY })

  await core.db.insert(schema.user).values({ id: "alice", name: "Alice", email: "alice@example.com" })
  await core.db.insert(schema.user).values({ id: "bob", name: "Bob", email: "bob@example.com" })

  return core
}
