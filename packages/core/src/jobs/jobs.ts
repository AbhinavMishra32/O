/**
 * Work due at a time, kept in the database, so a restart never loses it
 * (pg-boss, in its own `pgboss` schema of the same Postgres).
 *
 *   jobs.handle("go-on", async (chatId) => …)    what a job does
 *   await jobs.start()
 *   await jobs.at("go-on", chatId, inAMinute)    set, or moved there if it's waiting already
 *
 * One job per key waits in each queue. With several servers, each job is taken
 * by exactly one of them; one that throws is tried twice more.
 *
 * A job is a reminder, not the truth: what it does reads the database first,
 * so one that's no longer needed does nothing.
 *
 * Queues today: "go-on", a chat the model was too busy to finish
 * (chat/runner.ts). Routines and reminders come here too when they're built.
 *
 * Uses:    pg-boss, @app/db (its URL, or the PGlite in this process)
 * Used by: index.ts (core.jobs), chat/runner.ts, apps/server index.ts (start, stop)
 * Built:   5.10
 */
import type { DB } from "@app/db"
import { MEMORY } from "@app/db"
import { fromPglite, type PGliteLike, PgBoss } from "pg-boss"

export type JobQueue = "go-on"

const QUEUES: JobQueue[] = ["go-on"]

/** How often each queue is checked for what's due, so also how late a job can be. */
const CHECK_SECONDS = 10

/** A job may wait for a year; pg-boss drops older ones. */
const KEEP_SECONDS = 365 * 24 * 60 * 60

export class Jobs {
  private open: () => PgBoss
  private boss: PgBoss | null = null
  private handlers = new Map<JobQueue, (key: string) => Promise<void>>()

  constructor(db: DB, databaseUrl?: string) {
    this.open = () => {
      if (databaseUrl !== undefined && databaseUrl !== MEMORY) {
        return new PgBoss({ connectionString: databaseUrl, max: 3, schedule: false })
      }
      // The same PGlite the app uses: it's one process, so there's one connection.
      const client = (db as unknown as { $client: PGliteLike }).$client
      return new PgBoss({ db: fromPglite(client), schedule: false })
    }
  }

  /** What a queue's jobs do. Say so before start(). */
  handle(queue: JobQueue, run: (key: string) => Promise<void>): void {
    this.handlers.set(queue, run)
  }

  /** Does the job for `key` now. */
  async run(queue: JobQueue, key: string): Promise<void> {
    await this.handlers.get(queue)?.(key)
  }

  /** Runs the job for `key` at `when`. */
  async at(queue: JobQueue, key: string, when: Date): Promise<void> {
    if (this.boss === null) {
      throw new Error("Jobs haven't started.")
    }
    await this.boss.upsert(queue, { key }, { singletonKey: key, startAfter: when })
  }

  async start(): Promise<void> {
    if (this.boss !== null) {
      return
    }
    const boss = this.open()
    boss.on("error", (error) => console.error("Jobs:", error))
    await boss.start()

    for (const queue of QUEUES) {
      await boss.createQueue(queue, {
        policy: "stately",
        retentionSeconds: KEEP_SECONDS,
        retryLimit: 2,
        retryDelay: 60,
      })
      await boss.work<{ key: string }>(queue, { pollingIntervalSeconds: CHECK_SECONDS }, async ([job]) => {
        if (job !== undefined) {
          await this.run(queue, job.data.key)
        }
      })
    }
    this.boss = boss
  }

  async stop(): Promise<void> {
    const boss = this.boss
    this.boss = null
    await boss?.stop({ graceful: false })
  }
}
