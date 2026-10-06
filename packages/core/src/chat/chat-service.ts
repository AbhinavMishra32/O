/**
 * Chats: conversations with an agent.
 *
 * An agent can have many chats, and they're independent: each has its own
 * history and its own queue of runs. Like agents, every method takes the
 * userId of whoever is asking, and someone else's chat is "not found".
 *
 * A chat's messages aren't stored here: they're the message.completed events
 * in the event log, read back in order.
 *
 * Uses:    @app/protocol (ChatInfo, Message), agents/service.ts (checkOwnership),
 *          chat/event-log.ts (messages), db `chat` table
 * Used by: chat/run-service.ts (checkOwnership), server routes/chats.ts
 * Built:   3.2
 */
import type { DB } from "@app/db"
import { schema } from "@app/db"
import type { ChatInfo, Message } from "@app/protocol"
import { and, desc, eq } from "drizzle-orm"
import { v7 as uuidv7 } from "uuid"
import type { AgentService } from "../agents/service.ts"
import { InvalidRequestError, NotFoundError } from "../errors.ts"
import type { EventLog } from "./event-log.ts"

export const MAX_TITLE_LENGTH = 100

/** Every chat starts with this; renaming it (by you, or automatically later) is up to you. */
const NEW_CHAT_TITLE = "New chat"

const table = schema.chat

export class ChatService {
  private db: DB
  private agents: AgentService
  private events: EventLog

  constructor(db: DB, agents: AgentService, events: EventLog) {
    this.db = db
    this.agents = agents
    this.events = events
  }

  /** A new, empty chat with one of the user's agents. */
  create(userId: string, agentId: string): ChatInfo {
    this.agents.checkOwnership(userId, agentId)

    const chatId = uuidv7()
    this.db.insert(table).values({ id: chatId, userId, agentId, title: NEW_CHAT_TITLE }).run()

    return this.get(userId, chatId)
  }

  /** The agent's chats, most recently used first. */
  list(userId: string, agentId: string): ChatInfo[] {
    // Someone else's agent is "not found", not an empty list.
    this.agents.checkOwnership(userId, agentId)

    const rows = this.db
      .select()
      .from(table)
      .where(and(eq(table.agentId, agentId), eq(table.userId, userId)))
      .orderBy(desc(table.updatedAt), desc(table.id))
      .all()

    const chats: ChatInfo[] = []
    for (const row of rows) {
      chats.push(toChatInfo(row))
    }
    return chats
  }

  get(userId: string, chatId: string): ChatInfo {
    const row = this.findOwnChat(userId, chatId)
    return toChatInfo(row)
  }

  rename(userId: string, chatId: string, title: string): ChatInfo {
    this.findOwnChat(userId, chatId)
    const cleanTitle = cleanChatTitle(title)

    this.db.update(table).set({ title: cleanTitle, updatedAt: new Date() }).where(eq(table.id, chatId)).run()

    return this.get(userId, chatId)
  }

  /** Deletes the chat. Its runs and events go with it (3.3: the foreign keys cascade). */
  remove(userId: string, chatId: string): void {
    this.findOwnChat(userId, chatId)
    this.db.delete(table).where(eq(table.id, chatId)).run()
  }

  /** Everything said in the chat, oldest first. */
  messages(userId: string, chatId: string): Message[] {
    this.findOwnChat(userId, chatId)
    return this.events.messages(chatId)
  }

  /** Marks the chat as just used, so it lists first. RunService calls this when you send a message. */
  touch(chatId: string): void {
    this.db.update(table).set({ updatedAt: new Date() }).where(eq(table.id, chatId)).run()
  }

  /**
   * Throws "not found" unless the chat exists and belongs to this user.
   * RunService calls this before queueing a message.
   */
  checkOwnership(userId: string, chatId: string): ChatInfo {
    return this.get(userId, chatId)
  }

  /** The chat's row, if it exists and belongs to this user. */
  private findOwnChat(userId: string, chatId: string) {
    const row = this.db
      .select()
      .from(table)
      .where(and(eq(table.id, chatId), eq(table.userId, userId)))
      .get()

    if (!row) {
      throw new NotFoundError("Chat not found")
    }
    return row
  }
}

function cleanChatTitle(title: string): string {
  const trimmed = title.trim()

  if (trimmed === "") {
    throw new InvalidRequestError("Give the chat a title")
  }
  if (trimmed.length > MAX_TITLE_LENGTH) {
    throw new InvalidRequestError(`Titles can be at most ${MAX_TITLE_LENGTH} characters`)
  }
  return trimmed
}

/** Dates as milliseconds, the way the apps receive them. */
function toChatInfo(row: typeof table.$inferSelect): ChatInfo {
  return {
    id: row.id,
    agentId: row.agentId,
    title: row.title,
    createdAt: row.createdAt.getTime(),
    updatedAt: row.updatedAt.getTime(),
  }
}
