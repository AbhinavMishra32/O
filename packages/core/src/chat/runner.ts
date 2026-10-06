/**
 * The runner: takes queued runs and drives them to the end.
 *
 * For each run it can start (one per chat at a time, many chats at once):
 *
 *   1. markRunning                         run.started → the apps
 *   2. buildRunInput                       instructions + memory list + history
 *   3. runtime.run(input, signal)          the agent loop (pi)
 *        text / thinking deltas          → events.live   (pushed, not saved)
 *        message.completed               → events.save   (saved, then pushed)
 *   4. finish                              run.finished → the apps
 *   5. wake                                start whatever was waiting
 *
 * Stop: cancel() aborts the run's AbortController. The signal reaches pi and
 * the model request; the reply so far is saved and the run ends "cancelled".
 *
 * This is where the server's routes come in for chat: send() and cancel().
 *
 * Uses:    chat/run-service.ts, chat/event-log.ts, chat/context.ts,
 *          agents/service.ts, agents/memory.ts, runtime/agent-runtime.ts
 * Used by: index.ts (start), server routes/chats.ts (send), routes/runs.ts (cancel)
 * Built:   3.5
 */
import type { RunInfo } from "@app/protocol"
import type { MemoryService } from "../agents/memory.ts"
import type { AgentService } from "../agents/service.ts"
import type { AgentRuntime } from "../runtime/agent-runtime.ts"
import type { EventLog } from "./event-log.ts"
import type { RunRecord, RunService } from "./run-service.ts"

export class Runner {
  private runs: RunService
  private events: EventLog
  private agents: AgentService
  private memory: MemoryService
  private runtime: AgentRuntime

  /** The runs going right now, by run id, so Stop can abort them. */
  private running = new Map<string, AbortController>()

  constructor(
    runs: RunService,
    events: EventLog,
    agents: AgentService,
    memory: MemoryService,
    runtime: AgentRuntime,
  ) {
    this.runs = runs
    this.events = events
    this.agents = agents
    this.memory = memory
    this.runtime = runtime
  }

  /** Called once when the server starts: clean up after a crash, then start queued runs. */
  start(): void {
    throw new Error("not built yet: 3.5")
  }

  /** You sent a message: queue a run for it and start it if the chat is free. */
  send(_userId: string, _chatId: string, _text: string, _clientMessageId: string): RunInfo {
    throw new Error("not built yet: 3.5")
  }

  /** Stop. A queued run is just cancelled; a running one is aborted. */
  cancel(_userId: string, _runId: string): void {
    throw new Error("not built yet: 3.5")
  }

  /** Starts every run that can start now. */
  private wake(): void {
    throw new Error("not built yet: 3.5")
  }

  /** Steps 1–5 above, for one run. */
  private async execute(_run: RunRecord): Promise<void> {
    throw new Error("not built yet: 3.5")
  }
}
