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
import type { ChatInfo, Message } from "@app/protocol"
import type { AgentService } from "../agents/service.ts"
import type { EventLog } from "./event-log.ts"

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
  create(_userId: string, _agentId: string): ChatInfo {
    throw new Error("not built yet: 3.2")
  }

  /** The agent's chats, most recently used first. */
  list(_userId: string, _agentId: string): ChatInfo[] {
    throw new Error("not built yet: 3.2")
  }

  get(_userId: string, _chatId: string): ChatInfo {
    throw new Error("not built yet: 3.2")
  }

  rename(_userId: string, _chatId: string, _title: string): ChatInfo {
    throw new Error("not built yet: 3.2")
  }

  /** Deletes the chat with its runs and events. */
  remove(_userId: string, _chatId: string): void {
    throw new Error("not built yet: 3.2")
  }

  /** Everything said in the chat, oldest first. */
  messages(_userId: string, _chatId: string): Message[] {
    throw new Error("not built yet: 3.2")
  }
}
