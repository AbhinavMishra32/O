/**
 * Chats and runs.
 *
 *   agent ─ has many ─▶ chat ─ has many ─▶ run
 *
 * A chat is one conversation with an agent. A run is one turn: the agent
 * answering one message. The run has the status ("is it busy?"); the agent
 * and the chat never do.
 *
 * Used by: events.ts, core (ChatService, RunService, Runner), server routes,
 * and the client.
 */

export interface ChatInfo {
  id: string
  agentId: string
  title: string
  createdAt: number
  updatedAt: number
}

/**
 *   queued ──▶ running ──▶ completed
 *      │          ├──────▶ failed
 *      └──────────┴──────▶ cancelled   (you pressed Stop)
 */
export type RunStatus = "queued" | "running" | "completed" | "failed" | "cancelled"

/** Why a run ended. Phase 7 adds "requires_approval". */
export type StopReason = "end_turn" | "max_tokens" | "cancelled" | "error"

export interface RunInfo {
  id: string
  chatId: string
  agentId: string
  status: RunStatus
  /** Set when the run ends. */
  stopReason: StopReason | null
  /** What went wrong, when status is "failed". */
  error: string | null
  createdAt: number
  startedAt: number | null
  finishedAt: number | null
}

/** POST /api/chats/:chatId/messages */
export interface SendMessageRequest {
  text: string
  /**
   * Made by the app (a UUID) for each message you send. If the request is
   * retried, the server sees the same id and doesn't answer it twice.
   */
  clientMessageId: string
}
