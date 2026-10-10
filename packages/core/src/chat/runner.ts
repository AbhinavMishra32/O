/**
 * The runner: takes queued runs and drives them to the end.
 *
 * Nothing polls. Sending a message calls wake(), and so does every run that
 * ends; wake() starts each run that can start now (one per chat at a time,
 * many chats at once). For each run:
 *
 *   1. markRunning                         run.started → the apps
 *   2. recall + buildRunInput              instructions + memory + the chat so far + tools
 *   3. runtime.run(input, signal)          the agent loop (pi), tools included
 *        AG-UI streaming events          → events.live   (pushed, not saved)
 *        message.completed               → events.save   (saved, then pushed):
 *                                          text, thinking, tool calls, tool results
 *   4. finish                              run.finished → the apps
 *   5. wake                                start whatever was waiting
 *
 * Stop: cancel() aborts the run's AbortController. The signal reaches pi and
 * the model request; what was written is saved and the run ends "cancelled".
 *
 * Runs are async work inside this one process: hundreds can be waiting on
 * their models at once. In Phase 9 runners move to their own processes.
 *
 * Uses:    chat/run-service.ts, chat/event-log.ts, chat/context.ts,
 *          agents/service.ts, runtime/agent-runtime.ts, tools/tool.ts, @app/memory (Memory)
 * Used by: index.ts, server routes/chats.ts (send), routes/runs.ts (cancel),
 *          server index.ts (start)
 * Memory never blocks a reply: if recall fails, the agent answers without
 * it and the error is logged.
 *
 * Built:   3.5 · tools 4.1 · memory 4.4
 */
import { Memory, type Recalled } from "@app/memory"
import type { Message, RunInfo, StopReason } from "@app/protocol"
import type { AgentService } from "../agents/service.ts"
import type { AgentRuntime } from "../runtime/agent-runtime.ts"
import type { ToolDef } from "../tools/tool.ts"
import { buildRunInput } from "./context.ts"
import type { EventLog } from "./event-log.ts"
import { type RunRecord, type RunService, toRunInfo } from "./run-service.ts"

export class Runner {
  private runs: RunService
  private events: EventLog
  private agents: AgentService
  private runtime: AgentRuntime
  /** What every agent can do. */
  private tools: ToolDef<unknown>[]
  /** What every agent remembers. No parts: no memory. */
  private memory: Memory

  /** The runs going right now, by run id, so Stop can abort them. */
  private running = new Map<string, AbortController>()

  constructor(
    runs: RunService,
    events: EventLog,
    agents: AgentService,
    runtime: AgentRuntime,
    tools: ToolDef<unknown>[] = [],
    memory: Memory = new Memory({}),
  ) {
    this.runs = runs
    this.events = events
    this.agents = agents
    this.runtime = runtime
    this.tools = tools
    this.memory = memory
  }

  /** Called once when the server starts: clean up after a crash, then start queued runs. */
  start(): void {
    this.runs.failInterrupted()
    this.wake()
  }

  /** You sent a message: queue a run for it and start it if the chat is free. */
  send(userId: string, chatId: string, text: string, clientMessageId: string): RunInfo {
    const queued = this.runs.enqueue(userId, chatId, text, clientMessageId)
    this.wake()
    return toRunInfo(this.runs.get(userId, queued.id))
  }

  /** Stop. A queued run is just cancelled; a running one is aborted. A finished one stays as it is. */
  cancel(userId: string, runId: string): void {
    const run = this.runs.get(userId, runId)

    if (run.status === "queued") {
      this.runs.finish(run.id, { status: "cancelled", stopReason: "cancelled" })
      return
    }

    const controller = this.running.get(run.id)
    if (controller) {
      controller.abort()
    }
  }

  /** Starts every run that can start now. */
  private wake(): void {
    for (const run of this.runs.nextToStart()) {
      // Marked running right here, before the next loop round, so the same
      // run can never be started twice.
      this.runs.markRunning(run.id)
      const controller = new AbortController()
      this.running.set(run.id, controller)

      // Not awaited: each run goes on by itself. execute() handles its own
      // errors; this catch is only a last safety net.
      this.execute(run, controller).catch((error: unknown) => {
        console.error(`Runner: run ${run.id} broke`, error)
      })
    }
  }

  /** Steps 2–5 above, for one run. */
  private async execute(run: RunRecord, controller: AbortController): Promise<void> {
    try {
      const agent = this.agents.get(run.userId, run.agentId)
      // This run's message and everything before it; not messages still queued after it.
      const history = this.events.messages(run.chatId, run.id)
      const memory = await this.recall(run, history)
      const input = buildRunInput(run, agent, history, this.tools, memory)

      let stopReason: StopReason = "end_turn"
      for await (const event of this.runtime.run(input, controller.signal)) {
        if (event.type === "message.completed") {
          this.events.save(run.userId, run.chatId, run.id, {
            type: "message.completed",
            message: event.message,
          })
          continue
        }
        if (event.type === "finished") {
          stopReason = event.stopReason
          continue
        }
        this.events.live(run.userId, run.chatId, run.id, event)
      }

      if (stopReason === "cancelled") {
        this.runs.finish(run.id, { status: "cancelled", stopReason })
      } else {
        this.runs.finish(run.id, { status: "completed", stopReason })
      }
    } catch (error) {
      if (controller.signal.aborted) {
        this.runs.finish(run.id, { status: "cancelled", stopReason: "cancelled" })
      } else {
        this.runs.finish(run.id, { status: "failed", stopReason: "error", error: messageOf(error) })
      }
    } finally {
      // Whatever happened: stop the model request if it's still going, forget
      // the run's live events, and start what was waiting.
      controller.abort()
      this.events.endLive(run.id)
      this.running.delete(run.id)
      this.wake()
    }
  }

  /** What the agent remembers for this run. Undefined when memory is off or recall failed. */
  private async recall(run: RunRecord, history: Message[]): Promise<Recalled | undefined> {
    if (this.memory.all().length === 0) {
      return undefined
    }

    try {
      return await this.memory.recall(
        { userId: run.userId, agentId: run.agentId },
        { text: lastUserText(history), tokenBudget: MEMORY_TOKEN_BUDGET, excludeChatId: run.chatId },
      )
    } catch (error) {
      console.error(`Runner: memory recall failed for run ${run.id}; answering without it`, error)
      return undefined
    }
  }
}

/**
 * How much memory may go into a turn, in tokens: about 64 KB of documents.
 * For scale: Claude Code loads the first 25 KB of its MEMORY.md, Codex 32 KiB
 * of AGENTS.md by default (64 KiB in its docs' example of raising it). It's in
 * the system prompt, which providers cache, so a big one stays cheap.
 */
const MEMORY_TOKEN_BUDGET = 16_000

/** The text of the latest user message: what memory is recalled for. */
function lastUserText(history: Message[]): string {
  for (let index = history.length - 1; index >= 0; index--) {
    const message = history[index]
    if (message?.role === "user" && typeof message.content === "string") {
      return message.content
    }
  }
  return ""
}

function messageOf(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }
  return String(error)
}
