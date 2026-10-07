/**
 * Runs: one turn of the agent answering, stored in the `run` table.
 *
 *   queued ──▶ running ──▶ completed | failed | cancelled
 *
 * The run table *is* the queue. Sending a message saves it and adds a queued
 * run; the runner then picks runs up with nextToStart(). One chat runs one
 * run at a time (the next waits its turn); different chats run side by side.
 *
 * This class only reads and writes runs. Actually running them is the
 * Runner's job.
 *
 * Uses:    @app/protocol (RunInfo, RunStatus, StopReason), chat/chat-service.ts
 *          (checkOwnership), chat/event-log.ts (message + run events), db `run` table
 * Used by: chat/runner.ts
 * Built:   3.3 (failInterrupted in 3.5, active in 3.6)
 */
import type { DB } from "@app/db"
import { schema } from "@app/db"
import type { RunInfo, StopReason, UserMessage } from "@app/protocol"
import { and, asc, eq, inArray } from "drizzle-orm"
import { v7 as uuidv7 } from "uuid"
import { InvalidRequestError, NotFoundError } from "../errors.ts"
import type { ChatService } from "./chat-service.ts"
import type { EventLog } from "./event-log.ts"

/** A run plus its owner. Core needs the owner; the apps never see it. */
export interface RunRecord extends RunInfo {
  userId: string
}

/** How a run ended. */
export interface RunOutcome {
  status: "completed" | "failed" | "cancelled"
  stopReason: StopReason
  error?: string
}

/** A message is sent to the model on every later turn, so it can't be endless. */
export const MAX_MESSAGE_BYTES = 100_000

const table = schema.run

export class RunService {
  private db: DB
  private chats: ChatService
  private events: EventLog

  constructor(db: DB, chats: ChatService, events: EventLog) {
    this.db = db
    this.chats = chats
    this.events = events
  }

  /**
   * Saves your message and queues a run to answer it. The same
   * clientMessageId twice returns the first run instead of making a second.
   */
  enqueue(userId: string, chatId: string, text: string, clientMessageId: string): RunRecord {
    const chat = this.chats.checkOwnership(userId, chatId)

    // Sent twice (a retried request, a double click): answer it once.
    // Everything here is synchronous, so nothing can slip in between this
    // check and the insert below; the unique index on (chat, clientMessageId)
    // is the backstop anyway.
    const existing = this.db
      .select()
      .from(table)
      .where(and(eq(table.chatId, chatId), eq(table.clientMessageId, clientMessageId)))
      .get()
    if (existing) {
      return toRunRecord(existing)
    }

    const message: UserMessage = { id: uuidv7(), role: "user", content: cleanMessage(text) }
    const runId = uuidv7()

    // All or nothing: never a run without its message, or a message without its run.
    // The events are only stored inside the transaction, and pushed to the
    // apps after it's committed.
    const messageEvent = this.db.transaction(() => {
      this.db
        .insert(table)
        .values({ id: runId, userId, chatId, agentId: chat.agentId, status: "queued", clientMessageId })
        .run()
      const stored = this.events.store(userId, chatId, runId, { type: "message.completed", message })
      this.chats.touch(chatId)
      return stored
    })
    this.events.publish(userId, messageEvent)

    const run = this.findRun(runId)
    this.events.save(userId, chatId, runId, { type: "run.queued", run: toRunInfo(run) })
    return run
  }

  get(userId: string, runId: string): RunRecord {
    const row = this.db
      .select()
      .from(table)
      .where(and(eq(table.id, runId), eq(table.userId, userId)))
      .get()

    if (!row) {
      throw new NotFoundError("Run not found")
    }
    return toRunRecord(row)
  }

  /** Your runs that haven't finished (queued or running), oldest first. */
  active(userId: string): RunInfo[] {
    const rows = this.db
      .select()
      .from(table)
      .where(and(eq(table.userId, userId), inArray(table.status, ["queued", "running"])))
      .orderBy(asc(table.createdAt), asc(table.id))
      .all()

    const runs: RunInfo[] = []
    for (const row of rows) {
      runs.push(toRunInfo(toRunRecord(row)))
    }
    return runs
  }

  /** The oldest queued run of every chat that has nothing running. */
  nextToStart(): RunRecord[] {
    // Chats with a run going are busy: their queued runs wait.
    const busyChats = new Set<string>()
    const runningRows = this.db
      .select({ chatId: table.chatId })
      .from(table)
      .where(eq(table.status, "running"))
      .all()
    for (const row of runningRows) {
      busyChats.add(row.chatId)
    }

    const queuedRows = this.db
      .select()
      .from(table)
      .where(eq(table.status, "queued"))
      .orderBy(asc(table.createdAt), asc(table.id))
      .all()

    const next: RunRecord[] = []
    for (const row of queuedRows) {
      if (busyChats.has(row.chatId)) {
        continue
      }
      // Only the oldest of each chat: the rest of that chat waits for it.
      busyChats.add(row.chatId)
      next.push(toRunRecord(row))
    }
    return next
  }

  /** queued → running */
  markRunning(runId: string): RunRecord {
    this.db.update(table).set({ status: "running", startedAt: new Date() }).where(eq(table.id, runId)).run()

    const run = this.findRun(runId)
    this.events.save(run.userId, run.chatId, run.id, { type: "run.started", run: toRunInfo(run) })
    return run
  }

  /** running (or queued) → completed, failed or cancelled */
  finish(runId: string, outcome: RunOutcome): RunRecord {
    this.db
      .update(table)
      .set({
        status: outcome.status,
        stopReason: outcome.stopReason,
        error: outcome.error ?? null,
        finishedAt: new Date(),
      })
      .where(eq(table.id, runId))
      .run()

    const run = this.findRun(runId)
    this.events.save(run.userId, run.chatId, run.id, { type: "run.finished", run: toRunInfo(run) })
    return run
  }

  /**
   * At startup: runs left "running" by a crash or restart become failed.
   * Their model request died with the old process; what they finished is saved.
   */
  failInterrupted(): void {
    const cutOff = this.db.select({ id: table.id }).from(table).where(eq(table.status, "running")).all()
    for (const row of cutOff) {
      this.finish(row.id, {
        status: "failed",
        stopReason: "error",
        error: "The server restarted while this was running.",
      })
    }
  }

  /** A run by id, for the runner (which already knows whose it is). */
  private findRun(runId: string): RunRecord {
    const row = this.db.select().from(table).where(eq(table.id, runId)).get()
    if (!row) {
      throw new NotFoundError("Run not found")
    }
    return toRunRecord(row)
  }
}

function cleanMessage(text: string): string {
  const trimmed = text.trim()

  if (trimmed === "") {
    throw new InvalidRequestError("Write a message first")
  }
  const size = Buffer.byteLength(trimmed, "utf8")
  if (size > MAX_MESSAGE_BYTES) {
    throw new InvalidRequestError(`Your message is too long (${size} bytes, max ${MAX_MESSAGE_BYTES})`)
  }
  return trimmed
}

/** Dates as milliseconds, the way the apps receive them. */
function toRunRecord(row: typeof table.$inferSelect): RunRecord {
  return {
    id: row.id,
    userId: row.userId,
    chatId: row.chatId,
    agentId: row.agentId,
    status: row.status,
    stopReason: row.stopReason,
    error: row.error,
    createdAt: row.createdAt.getTime(),
    startedAt: row.startedAt ? row.startedAt.getTime() : null,
    finishedAt: row.finishedAt ? row.finishedAt.getTime() : null,
  }
}

/** The run as the apps see it: without its owner. */
export function toRunInfo(run: RunRecord): RunInfo {
  return {
    id: run.id,
    chatId: run.chatId,
    agentId: run.agentId,
    status: run.status,
    stopReason: run.stopReason,
    error: run.error,
    createdAt: run.createdAt,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
  }
}
