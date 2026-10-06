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
 * Built:   3.3 (failInterrupted in 3.5)
 */
import type { DB } from "@app/db"
import type { RunInfo, StopReason } from "@app/protocol"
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
  enqueue(_userId: string, _chatId: string, _text: string, _clientMessageId: string): RunRecord {
    throw new Error("not built yet: 3.3")
  }

  get(_userId: string, _runId: string): RunRecord {
    throw new Error("not built yet: 3.3")
  }

  /** The oldest queued run of every chat that has nothing running. */
  nextToStart(): RunRecord[] {
    throw new Error("not built yet: 3.3")
  }

  /** queued → running */
  markRunning(_runId: string): RunRecord {
    throw new Error("not built yet: 3.3")
  }

  /** running (or queued) → completed, failed or cancelled */
  finish(_runId: string, _outcome: RunOutcome): RunRecord {
    throw new Error("not built yet: 3.3")
  }

  /** At startup: runs left "running" by a crash become failed. */
  failInterrupted(): void {
    throw new Error("not built yet: 3.5")
  }
}
