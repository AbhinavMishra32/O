/**
 * Before a test file's tests: the in-memory Postgres each of them gets a copy
 * of is made and migrated, so no test spends its time limit on it. After them,
 * every copy is closed: each is a whole Postgres.
 */
import { closeMemoryDbs, MEMORY, openDb } from "@app/db"
import { afterAll, beforeAll } from "vitest"

beforeAll(async () => {
  await openDb({ url: MEMORY })
})

afterAll(closeMemoryDbs)
