/**
 * What you say while the agent is working: messages waiting to reach it
 * (db `queued_message`, so they survive a restart and every device sees them).
 *
 *   steer       reaches the agent at its next step: the reply being written is
 *               cut short, tool calls already running finish first
 *   follow_up   waits until the agent is done, then gets a turn of its own
 *
 * A waiting message isn't in the chat yet. Until it reaches the agent you can
 * change it, send it now (follow_up → steer) or take it back. Reaching the
 * agent makes it a message.completed event in the same transaction that
 * deletes its row: never both, never neither.
 *
 * Every change sends the chat's whole queue to your apps (chat.queue).
 *
 * Uses:    db `queued_message`, chat/chat-service.ts, chat/event-log.ts, chat/run-service.ts
 * Used by: chat/runner.ts, server routes/chats.ts
 * Built:   5.10
 */
import type { DB, Tx } from "@app/db"
import { schema, storable } from "@app/db"
import type { QueuedDelivery, QueuedMessageChanges, QueuedMessageInfo, UserMessage } from "@app/protocol"
import { and, asc, eq } from "drizzle-orm"
import { v7 as uuidv7 } from "uuid"
import { NotFoundError } from "../errors.ts"
import type { ChatService } from "./chat-service.ts"
import type { EventLog } from "./event-log.ts"
import { cleanMessage, newUserMessage, type RunRecord } from "./run-service.ts"

const table = schema.queuedMessage

/** A waiting message as core keeps it: what the apps see, plus whose it is and how it will be saved. */
export interface QueuedRecord extends QueuedMessageInfo {
  userId: string
  message: UserMessage
}

export class MessageQueue {
  private db: DB
  private chats: ChatService
  private events: EventLog
  /** Told the moment a steer starts waiting, so the reply being written can be cut short for it. */
  private steerListeners = new Set<(chatId: string) => void>()

  constructor(db: DB, chats: ChatService, events: EventLog) {
    this.db = db
    this.chats = chats
    this.events = events
  }

  /** Your message waits for the agent. The same clientMessageId twice is the same message. */
  async add(
    userId: string,
    chatId: string,
    text: string,
    clientMessageId: string,
    delivery: QueuedDelivery,
  ): Promise<QueuedMessageInfo> {
    await this.chats.checkOwnership(userId, chatId)
    const message = storable(newUserMessage(text, clientMessageId))
    await this.db
      .insert(table)
      .values({ id: uuidv7(), userId, chatId, delivery, message, clientMessageId })
      .onConflictDoNothing()

    const waiting = await this.list(chatId)
    const record = waiting.find((item) => item.clientMessageId === clientMessageId)
    if (record === undefined) {
      throw new NotFoundError("That message already reached the agent.")
    }
    await this.changed(userId, chatId, record.delivery)
    return toInfo(record)
  }

  /** The chat's waiting messages, oldest first: the order they reach the agent in. */
  async list(chatId: string): Promise<QueuedRecord[]> {
    const rows = await this.db.select().from(table).where(eq(table.chatId, chatId)).orderBy(asc(table.id))
    return rows.map(toRecord)
  }

  /** Your own chat's waiting messages, as the apps see them. */
  async ofChat(userId: string, chatId: string): Promise<QueuedMessageInfo[]> {
    await this.chats.checkOwnership(userId, chatId)
    return (await this.list(chatId)).map(toInfo)
  }

  /** New words, or at the next step instead of after. "Not found" once it has reached the agent. */
  async update(
    userId: string,
    chatId: string,
    id: string,
    changes: QueuedMessageChanges,
  ): Promise<QueuedMessageInfo> {
    await this.chats.checkOwnership(userId, chatId)
    const record = (await this.list(chatId)).find((item) => item.id === id)
    if (record === undefined) {
      throw new NotFoundError("That message already reached the agent.")
    }

    const message = { ...record.message }
    if (changes.text !== undefined) {
      message.content = cleanMessage(changes.text)
    }
    const updated = await this.db
      .update(table)
      .set({ message: storable(message), delivery: changes.delivery ?? record.delivery })
      .where(eq(table.id, id))
      .returning()
    if (updated[0] === undefined) {
      throw new NotFoundError("That message already reached the agent.")
    }
    await this.changed(userId, chatId, updated[0].delivery)
    return toInfo(toRecord(updated[0]))
  }

  /** Taken back before it reached the agent. "Not found" once it has. */
  async remove(userId: string, chatId: string, id: string): Promise<void> {
    await this.chats.checkOwnership(userId, chatId)
    const removed = await this.db
      .delete(table)
      .where(and(eq(table.id, id), eq(table.chatId, chatId)))
      .returning({ id: table.id })
    if (removed.length === 0) {
      throw new NotFoundError("That message already reached the agent.")
    }
    await this.changed(userId, chatId)
  }

  /** You pressed Stop: every waiting message taken back, oldest first. */
  async clear(userId: string, chatId: string): Promise<QueuedMessageInfo[]> {
    const rows = await this.db.delete(table).where(eq(table.chatId, chatId)).returning()
    if (rows.length === 0) {
      return []
    }
    await this.changed(userId, chatId)
    return rows.map((row) => toInfo(toRecord(row))).sort((a, b) => a.id.localeCompare(b.id))
  }

  /** The messages to steer with now, oldest first. */
  async steers(chatId: string): Promise<QueuedRecord[]> {
    return (await this.list(chatId)).filter((record) => record.delivery === "steer")
  }

  /**
   * It reached the agent partway through a run: saved in that run, where the
   * agent read it, and its row gone. Saved even if you took it back a moment
   * ago, because the agent has read it.
   */
  async delivered(run: RunRecord, record: QueuedRecord): Promise<void> {
    const stored = await this.db.transaction(async (tx) => {
      await this.take(tx, record.id)
      await this.chats.touch(run.chatId, tx)
      return this.events.store(
        run.userId,
        run.chatId,
        run.id,
        { type: "message.completed", message: record.message },
        tx,
      )
    })
    this.events.publish(run.userId, stored)
    await this.changed(run.userId, run.chatId)
  }

  /** Deletes its row inside a transaction that saves it in the chat. */
  async take(tx: Tx, id: string): Promise<void> {
    await tx.delete(table).where(eq(table.id, id))
  }

  /** Every chat with messages waiting: after a restart, the free ones start theirs. */
  async chatsWaiting(): Promise<string[]> {
    const rows = await this.db.selectDistinct({ chatId: table.chatId }).from(table)
    return rows.map((row) => row.chatId)
  }

  /** Calls `listener` whenever a steer starts waiting. Returns "stop listening". */
  onSteer(listener: (chatId: string) => void): () => void {
    this.steerListeners.add(listener)
    return () => this.steerListeners.delete(listener)
  }

  /** Sends your apps the chat's queue as it is now, and wakes the run if there's something to steer it with. */
  async changed(userId: string, chatId: string, delivery?: QueuedDelivery): Promise<void> {
    const queued = (await this.list(chatId)).map(toInfo)
    this.events.queueChanged(userId, { type: "chat.queue", chatId, queued })
    if (delivery === "steer") {
      for (const listener of this.steerListeners) {
        listener(chatId)
      }
    }
  }
}

function toRecord(row: typeof table.$inferSelect): QueuedRecord {
  return {
    id: row.id,
    userId: row.userId,
    chatId: row.chatId,
    text: typeof row.message.content === "string" ? row.message.content : "",
    delivery: row.delivery,
    clientMessageId: row.clientMessageId,
    createdAt: row.createdAt.getTime(),
    message: row.message,
  }
}

/** What the apps see: without whose it is, or the message as it will be saved. */
function toInfo(record: QueuedRecord): QueuedMessageInfo {
  const { userId: _userId, message: _message, ...info } = record
  return info
}
