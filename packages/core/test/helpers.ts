/** Shared setup for core tests: a fresh database in a temporary folder, with two users. */
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { schema } from "@app/db"
import { createCore } from "../src/index.ts"

export const TEST_SECRET_KEY = "test-secret-key-that-is-long-enough-123"

export function createTestCore() {
  const dataDir = mkdtempSync(join(tmpdir(), "core-test-"))
  const core = createCore({ dataDir, secretKey: TEST_SECRET_KEY })

  core.db.insert(schema.user).values({ id: "alice", name: "Alice", email: "alice@example.com" }).run()
  core.db.insert(schema.user).values({ id: "bob", name: "Bob", email: "bob@example.com" }).run()

  return core
}
