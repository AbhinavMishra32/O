/**
 * Runs: one turn of the agent answering, stored in the `run` table.
 *
 *   queued ──▶ running ──▶ completed | failed | cancelled
 *
 * The run table *is* the queue. Sending a message saves it and adds a queued
 * run; the runner then picks runs up with nextToStart(). One chat runs one
 * run at a time (the next waits its turn); different chats run side by side.
 *
 * A run can also start without a new message: the agent goes on where a restart
 * or a busy model cut it off (enqueueContinue).
 *
 * This class only reads and writes runs. Actually running them is the
 * Runner's job.
 *
 * Uses:    @app/protocol (RunInfo, RunStatus, StopReason), chat/chat-service.ts
 *          (checkOwnership), chat/event-log.ts (message + run events), db `run` table
 * Used by: chat/runner.ts
 * Built:   3.3 (failInterrupted in 3.5, active in 3.6) · Postgres, going on after a cut 3.7
 */
import type { DB, Tx } from "@app/db"
import { schema, storable } from "@app/db"
import type { RunInfo, StopReason, UserMessage } from "@app/protocol"
import { and, asc, desc, eq, inArray, notExists, notInArray } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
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

/**
 * How many times in a row a chat goes on by itself after being cut off. If
 * going on is what breaks the server, it mustn't do it forever.
 */
export const MAX_GOING_ON = 3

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
  async enqueue(userId: string, chatId: string, text: string, clientMessageId: string): Promise<RunRecord> {
    return this.enqueueMessage(userId, chatId, newUserMessage(text, clientMessageId), clientMessageId)
  }

  /**
   * The same for a message made already: one that waited for the agent
   * (chat/message-queue.ts). `within` runs in the same transaction, so the
   * message leaves the waiting ones exactly when it joins the chat.
   */
  async enqueueMessage(
    userId: string,
    chatId: string,
    message: UserMessage,
    clientMessageId: string,
    within?: (tx: Tx) => Promise<void>,
  ): Promise<RunRecord> {
    const chat = await this.chats.checkOwnership(userId, chatId)
    const runId = uuidv7()

    // All or nothing: never a run without its message, or a message without its run.
    // The events are only stored inside the transaction, and pushed to the
    // apps after it's committed. Sent twice (a retried request, a double click),
    // the unique index on (chat, clientMessageId) lets one in: nothing comes back here.
    const messageEvent = await this.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(table)
        .values({ id: runId, userId, chatId, agentId: chat.agentId, status: "queued", clientMessageId })
        .onConflictDoNothing({ target: [table.chatId, table.clientMessageId] })
        .returning({ id: table.id })
      await within?.(tx)
      if (inserted.length === 0) {
        return null
      }
      const stored = await this.events.store(
        userId,
        chatId,
        runId,
        { type: "message.completed", message },
        tx,
      )
      await this.chats.touch(chatId, tx)
      if (typeof message.content === "string") {
        await this.chats.nameAfter(chatId, message.content, tx)
      }
      return stored
    })
    if (messageEvent === null) {
      return this.byClientMessageId(chatId, clientMessageId)
    }
    this.events.publish(userId, messageEvent)
    return this.announceQueued(runId)
  }

  /** A run with no new message: the agent goes on from where the chat is. */
  async enqueueContinue(userId: string, chatId: string): Promise<RunRecord> {
    const chat = await this.chats.checkOwnership(userId, chatId)
    const runId = uuidv7()
    await this.db.insert(table).values({
      id: runId,
      userId,
      chatId,
      agentId: chat.agentId,
      status: "queued",
      // Nobody sent it, so there's nothing to recognise twice; the column just can't be empty.
      clientMessageId: `continue:${runId}`,
    })
    return this.announceQueued(runId)
  }

  private async announceQueued(runId: string): Promise<RunRecord> {
    const run = await this.findRun(runId)
    await this.events.save(run.userId, run.chatId, runId, { type: "run.queued", run: toRunInfo(run) })
    return run
  }

  async get(userId: string, runId: string): Promise<RunRecord> {
    const rows = await this.db
      .select()
      .from(table)
      .where(and(eq(table.id, runId), eq(table.userId, userId)))
    const row = rows[0]
    if (!row) {
      throw new NotFoundError("Run not found")
    }
    return toRunRecord(row)
  }

  /** Your runs that haven't finished (queued or running), oldest first. */
  async active(userId: string): Promise<RunInfo[]> {
    const rows = await this.db
      .select()
      .from(table)
      .where(and(eq(table.userId, userId), inArray(table.status, ["queued", "running"])))
      .orderBy(asc(table.id))

    const runs: RunInfo[] = []
    for (const row of rows) {
      runs.push(toRunInfo(toRunRecord(row)))
    }
    return runs
  }

  /** The oldest queued run of every chat that has nothing running. */
  async nextToStart(): Promise<RunRecord[]> {
    // Chats with a run going are busy: their queued runs wait.
    const busyChats = new Set<string>()
    const runningRows = await this.db
      .select({ chatId: table.chatId })
      .from(table)
      .where(eq(table.status, "running"))
    for (const row of runningRows) {
      busyChats.add(row.chatId)
    }

    const queuedRows = await this.db
      .select()
      .from(table)
      .where(eq(table.status, "queued"))
      .orderBy(asc(table.id))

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

  /** The chat's runs that haven't finished: one answers, the rest wait. Oldest first. */
  async activeInChat(chatId: string): Promise<RunRecord[]> {
    const rows = await this.db
      .select()
      .from(table)
      .where(and(eq(table.chatId, chatId), inArray(table.status, ["queued", "running"])))
      .orderBy(asc(table.id))
    return rows.map(toRunRecord)
  }

  /** The chat's newest run, whatever its state. Null: it has none. */
  async latestInChat(chatId: string): Promise<RunRecord | null> {
    const rows = await this.db
      .select()
      .from(table)
      .where(eq(table.chatId, chatId))
      .orderBy(desc(table.id))
      .limit(1)
    return rows[0] ? toRunRecord(rows[0]) : null
  }

  /**
   * queued → running, in one step, and only while the chat has nothing else
   * running. Null: someone got there first (it was cancelled, or another
   * server took it).
   */
  async markRunning(runId: string): Promise<RunRecord | null> {
    const other = alias(table, "other_run")
    const chatIsBusy = this.db
      .select({ id: other.id })
      .from(other)
      .where(and(eq(other.chatId, table.chatId), eq(other.status, "running")))
    const claimed = await this.db
      .update(table)
      .set({ status: "running", startedAt: new Date() })
      .where(and(eq(table.id, runId), eq(table.status, "queued"), notExists(chatIsBusy)))
      .returning()
    if (claimed[0] === undefined) {
      return null
    }

    const run = toRunRecord(claimed[0])
    await this.events.save(run.userId, run.chatId, run.id, { type: "run.started", run: toRunInfo(run) })
    return run
  }

  /** running (or queued) → completed, failed or cancelled */
  async finish(runId: string, outcome: RunOutcome): Promise<RunRecord> {
    await this.db
      .update(table)
      .set({
        status: outcome.status,
        stopReason: outcome.stopReason,
        error: outcome.error === undefined ? null : storable(outcome.error),
        finishedAt: new Date(),
      })
      .where(eq(table.id, runId))

    const run = await this.findRun(runId)
    await this.events.save(run.userId, run.chatId, run.id, { type: "run.finished", run: toRunInfo(run) })
    return run
  }

  /**
   * At startup: runs a restart left "running" become failed. Their model
   * request died with the old process; what they finished is saved. Most end
   * "interrupted", and their chats come back so the runner can go on with
   * them; one cut off MAX_GOING_ON times in a row ends "error" and stays.
   *
   * `mine`: runs this process is running already. They're fine.
   */
  async failInterrupted(mine: string[] = []): Promise<{ userId: string; chatId: string }[]> {
    const running = eq(table.status, "running")
    const cutOff = await this.db
      .select()
      .from(table)
      .where(mine.length === 0 ? running : and(running, notInArray(table.id, mine)))

    const toGoOn: { userId: string; chatId: string }[] = []
    for (const run of cutOff) {
      const goesOn = await this.mayGoOn(run.chatId, run.id)
      await this.finish(run.id, {
        status: "failed",
        stopReason: goesOn ? "interrupted" : "error",
        error: goesOn
          ? "The server restarted while this was running. Picking it up again."
          : "The server restarted while this was running.",
      })
      if (goesOn) {
        toGoOn.push({ userId: run.userId, chatId: run.chatId })
      }
    }
    return toGoOn
  }

  /** Whether a run that was cut off may go on by itself: not if the ones just before it were cut off too. */
  async mayGoOn(chatId: string, runId: string): Promise<boolean> {
    const latest = await this.db
      .select({ id: table.id, stopReason: table.stopReason })
      .from(table)
      .where(eq(table.chatId, chatId))
      .orderBy(desc(table.id))
      .limit(MAX_GOING_ON + 1)
    const before = latest.filter((run) => run.id !== runId)
    return before.length < MAX_GOING_ON || before.some((run) => run.stopReason !== "interrupted")
  }

  /** A run by id, for the runner (which already knows whose it is). */
  private async findRun(runId: string): Promise<RunRecord> {
    const rows = await this.db.select().from(table).where(eq(table.id, runId))
    if (!rows[0]) {
      throw new NotFoundError("Run not found")
    }
    return toRunRecord(rows[0])
  }

  /** The run already made for this message. */
  private async byClientMessageId(chatId: string, clientMessageId: string): Promise<RunRecord> {
    const rows = await this.db
      .select()
      .from(table)
      .where(and(eq(table.chatId, chatId), eq(table.clientMessageId, clientMessageId)))
    if (!rows[0]) {
      throw new NotFoundError("Run not found")
    }
    return toRunRecord(rows[0])
  }
}

/** Your message as it's saved. It keeps the app's id for it, so the same one sent twice is recognised. */
export function newUserMessage(text: string, clientMessageId: string): UserMessage {
  return { id: uuidv7(), role: "user", content: cleanMessage(text), metadata: { clientMessageId } }
}

export function cleanMessage(text: string): string {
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
