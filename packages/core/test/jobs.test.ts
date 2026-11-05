/** Work due later (jobs/jobs.ts), with the real pg-boss on an in-memory Postgres. */
import { expect, it } from "vitest"
import { Jobs } from "../src/jobs/jobs.ts"
import { createTestCore } from "./helpers.ts"

it("keeps a job over a restart, and runs it once", { timeout: 60_000 }, async () => {
  const { db } = await createTestCore()
  const ran: string[] = []

  // The first server sets it twice, then goes away before it's due.
  const before = new Jobs(db)
  before.handle("go-on", async (key) => {
    ran.push(`before ${key}`)
  })
  await before.start()
  await before.at("go-on", "chat-1", new Date(Date.now() + 60_000))
  await before.at("go-on", "chat-1", new Date(Date.now() + 3_000))
  await before.stop()

  const after = new Jobs(db)
  after.handle("go-on", async (key) => {
    ran.push(`after ${key}`)
  })
  await after.start()
  await expect.poll(() => ran, { timeout: 40_000 }).toEqual(["after chat-1"])
  await after.stop()
})
