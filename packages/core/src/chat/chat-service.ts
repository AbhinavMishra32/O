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
import type { DB, Tx } from "@app/db"
import { schema } from "@app/db"
import type { ChatInfo, Message } from "@app/protocol"
import { and, desc, eq } from "drizzle-orm"
import { v7 as uuidv7 } from "uuid"
import type { AgentService } from "../agents/service.ts"
import { InvalidRequestError, NotFoundError } from "../errors.ts"
import type { EventLog } from "./event-log.ts"

export const MAX_TITLE_LENGTH = 100

/** Every chat starts with this. Your first message names it (nameAfter), and you can rename it. */
const NEW_CHAT_TITLE = "New chat"

/** As long as a name reads well in a list. */
const AUTO_TITLE_LENGTH = 60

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
  async create(userId: string, agentId: string): Promise<ChatInfo> {
    await this.agents.checkOwnership(userId, agentId)

    const chatId = uuidv7()
    await this.db.insert(table).values({ id: chatId, userId, agentId, title: NEW_CHAT_TITLE })

    return await this.get(userId, chatId)
  }

  /** The agent's chats, most recently used first. */
  async list(userId: string, agentId: string): Promise<ChatInfo[]> {
    // Someone else's agent is "not found", not an empty list.
    await this.agents.checkOwnership(userId, agentId)

    const rows = await this.db
      .select()
      .from(table)
      .where(and(eq(table.agentId, agentId), eq(table.userId, userId)))
      .orderBy(desc(table.updatedAt), desc(table.id))

    const chats: ChatInfo[] = []
    for (const row of rows) {
      chats.push(toChatInfo(row))
    }
    return chats
  }

  async get(userId: string, chatId: string): Promise<ChatInfo> {
    const row = await this.findOwnChat(userId, chatId)
    return toChatInfo(row)
  }

  async rename(userId: string, chatId: string, title: string): Promise<ChatInfo> {
    await this.findOwnChat(userId, chatId)
    const cleanTitle = cleanChatTitle(title)

    await this.db.update(table).set({ title: cleanTitle, updatedAt: new Date() }).where(eq(table.id, chatId))

    return await this.get(userId, chatId)
  }

  /** Deletes the chat. Its runs and events go with it (3.3: the foreign keys cascade). */
  async remove(userId: string, chatId: string): Promise<void> {
    await this.findOwnChat(userId, chatId)
    await this.db.delete(table).where(eq(table.id, chatId))
  }

  /** Everything said in the chat, oldest first. */
  async messages(userId: string, chatId: string): Promise<Message[]> {
    await this.findOwnChat(userId, chatId)
    return await this.events.messages(chatId)
  }

  /** Marks the chat as just used, so it lists first. RunService calls this when you send a message. */
  async touch(chatId: string, tx: DB | Tx = this.db): Promise<void> {
    await tx.update(table).set({ updatedAt: new Date() }).where(eq(table.id, chatId))
  }

  /** Names a chat that has no name yet after what was said in it. A name you gave it stays. */
  async nameAfter(chatId: string, said: string, tx: DB | Tx = this.db): Promise<void> {
    const title = titleFrom(said)
    if (title !== null) {
      await tx
        .update(table)
        .set({ title })
        .where(and(eq(table.id, chatId), eq(table.title, NEW_CHAT_TITLE)))
    }
  }

  /**
   * Throws "not found" unless the chat exists and belongs to this user.
   * RunService calls this before queueing a message.
   */
  async checkOwnership(userId: string, chatId: string): Promise<ChatInfo> {
    return await this.get(userId, chatId)
  }

  /** The chat's row, if it exists and belongs to this user. */
  private async findOwnChat(userId: string, chatId: string) {
    const row = (
      await this.db
        .select()
        .from(table)
        .where(and(eq(table.id, chatId), eq(table.userId, userId)))
        .limit(1)
    )[0]

    if (!row) {
      throw new NotFoundError("Chat not found")
    }
    return row
  }
}

/** A chat's name from its first message: its first line, cut at a word. Null when there are no words in it. */
export function titleFrom(said: string): string | null {
  const line = said
    .split("\n")
    .map((text) => text.trim().replace(/\s+/g, " "))
    .find((text) => text !== "")
  if (line === undefined) {
    return null
  }
  if (line.length <= AUTO_TITLE_LENGTH) {
    return line
  }
  const cut = line.slice(0, AUTO_TITLE_LENGTH)
  const lastSpace = cut.lastIndexOf(" ")
  // One very long word (a link) is cut where it is.
  return `${(lastSpace > 20 ? cut.slice(0, lastSpace) : cut).replace(/[\s,.;:]+$/, "")}…`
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
