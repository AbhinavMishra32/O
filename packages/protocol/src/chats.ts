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

/**
 * Why a run ended. "interrupted": the server restarted, or the model dropped
 * out, partway through; the chat goes on by itself in the next run.
 * Phase 7 adds "requires_approval".
 */
export type StopReason = "end_turn" | "max_tokens" | "cancelled" | "error" | "interrupted"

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

/**
 * When a message you send while the agent is working reaches it:
 *
 *   steer       at its next step: the reply being written is cut short, tool calls already running finish first
 *   follow_up   once it's done, as a turn of its own
 */
export type QueuedDelivery = "steer" | "follow_up"

/** A message waiting for the agent. Once it reaches the agent it's an ordinary message in the chat. */
export interface QueuedMessageInfo {
  id: string
  chatId: string
  text: string
  delivery: QueuedDelivery
  clientMessageId: string
  createdAt: number
}

/** What sending a message did: started (or queued) a run, or left it waiting for the agent that's working. */
export type SendMessageResult = { run: RunInfo } | { queued: QueuedMessageInfo }

/** POST /api/runs/:runId/cancel: what was still waiting comes back, for the composer. */
export interface CancelRunResult {
  takenBack: QueuedMessageInfo[]
}

/** PATCH /api/chats/:chatId/queue/:id */
export interface QueuedMessageChanges {
  text?: string
  delivery?: QueuedDelivery
}

/** POST /api/chats/:chatId/messages */
export interface SendMessageRequest {
  text: string
  /** Only matters while the agent works. Left out: steer. */
  delivery?: QueuedDelivery
  /**
   * Made by the app (a UUID) for each message you send. If the request is
   * retried, the server sees the same id and doesn't answer it twice.
   */
  clientMessageId: string
}
