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
 * You write while the agent works: the message waits for it (message-queue.ts).
 * A steer cuts the reply short and is taken in at the next step; a follow-up
 * gets the next run (drain).
 *
 * Cut off partway, a chat goes on by itself, up to MAX_GOING_ON times in a row:
 *   the server restarted     at once, when it's back (start)
 *   the model was too busy   a minute later, through a job, so a restart
 *                            meanwhile changes nothing (goOn)
 *
 * wake, send, cancel and drain take turns (inTurn): each reads the database and
 * then acts on it, and nothing may change in between.
 *
 * Stop: cancel() aborts the run's AbortController. The signal reaches pi and
 * the model request; what was written is saved and the run ends "cancelled".
 * Messages still waiting come back to you.
 *
 * Runs are async work inside this one process: hundreds can be waiting on
 * their models at once. In Phase 9 runners move to their own processes.
 *
 * Uses:    chat/run-service.ts, chat/event-log.ts, chat/context.ts, chat/message-queue.ts, chat/compaction.ts, jobs/jobs.ts,
 *          agents/service.ts, runtime/agent-runtime.ts, tools/tool.ts, @app/memory (Memory)
 * Used by: index.ts, server routes/chats.ts (send), routes/runs.ts (cancel),
 *          server index.ts (start)
 * Memory never blocks a reply: if recall fails, the agent answers without
 * it and the error is logged.
 *
 * Built:   3.5 · tools 4.1 · memory 4.4 · steering, going on, summaries 5.10
 */
import { Memory, type Recalled } from "@app/memory"
import type {
  CancelRunResult,
  Message,
  QueuedDelivery,
  SendMessageResult,
  StopReason,
  UserMessage,
} from "@app/protocol"
import type { AgentService } from "../agents/service.ts"
import type { Jobs } from "../jobs/jobs.ts"
import type { AgentRuntime, RunInput, Steering } from "../runtime/agent-runtime.ts"
import { isTransient } from "../runtime/retry.ts"
import type { ToolDef } from "../tools/tool.ts"
import type { ChatCompaction } from "./compaction.ts"
import { buildRunInput } from "./context.ts"
import type { EventLog } from "./event-log.ts"
import type { MessageQueue, QueuedRecord } from "./message-queue.ts"
import { type RunOutcome, type RunRecord, type RunService, toRunInfo } from "./run-service.ts"

/** How long a chat waits before going on after the model was too busy to finish. */
export const GO_ON_AFTER_MS = 60_000

/** What the runner works with. */
export interface RunnerParts {
  runs: RunService
  events: EventLog
  agents: AgentService
  queue: MessageQueue
  runtime: AgentRuntime
  jobs: Jobs
  /** What every agent can do. */
  tools?: ToolDef<unknown>[]
  /** What every agent remembers. Left out: nothing. */
  memory?: Memory
  /** Summarizes long chats. Left out: every run reads the whole chat. */
  compaction?: ChatCompaction
  /** A model's context, in tokens, when it's known. */
  contextWindowOf?: (userId: string, provider: string, model: string) => number | undefined
}

export class Runner {
  private runs: RunService
  private events: EventLog
  private agents: AgentService
  private queue: MessageQueue
  private runtime: AgentRuntime
  private jobs: Jobs
  private tools: ToolDef<unknown>[]
  private memory: Memory
  private compaction: ChatCompaction | undefined
  private contextWindowOf: NonNullable<RunnerParts["contextWindowOf"]>

  /** The runs going right now, by run id, so Stop can abort them. */
  private running = new Map<string, AbortController>()

  /** What tells each running chat's turn that a steer is waiting, by chat id. */
  private steerAlarms = new Map<string, Set<() => void>>()

  /** The last thing done inTurn, which the next one waits for. */
  private turn: Promise<unknown> = Promise.resolve()

  constructor(parts: RunnerParts) {
    this.runs = parts.runs
    this.events = parts.events
    this.agents = parts.agents
    this.queue = parts.queue
    this.runtime = parts.runtime
    this.jobs = parts.jobs
    this.tools = parts.tools ?? []
    this.memory = parts.memory ?? new Memory({})
    this.compaction = parts.compaction
    this.contextWindowOf = parts.contextWindowOf ?? (() => undefined)

    this.jobs.handle("go-on", (chatId) => this.goOn(chatId))
    this.queue.onSteer((chatId) => {
      for (const ring of this.steerAlarms.get(chatId) ?? []) {
        ring()
      }
    })
  }

  /**
   * Called once when the server starts, after any older server is gone: chats
   * a restart cut off go on, waiting messages get their turn, queued runs start.
   */
  async start(): Promise<void> {
    const cutOff = await this.inTurn(() => this.runs.failInterrupted([...this.running.keys()]))
    const chatIds = new Set([...cutOff.map((run) => run.chatId), ...(await this.queue.chatsWaiting())])

    for (const chatId of chatIds) {
      // One chat that can't go on mustn't keep the others from it.
      try {
        await this.goOn(chatId)
        await this.drain(chatId)
      } catch (error) {
        console.error(`Runner: chat ${chatId} couldn't go on after the restart`, error)
      }
    }
    await this.wake()
  }

  /**
   * You sent a message. The chat is free: a run answers it. The agent is
   * working: it waits, to steer the reply being written or to follow it.
   */
  async send(
    userId: string,
    chatId: string,
    text: string,
    clientMessageId: string,
    delivery: QueuedDelivery = "steer",
  ): Promise<SendMessageResult> {
    const result = await this.inTurn(async (): Promise<SendMessageResult> => {
      // A retried request: the message is in the chat already.
      const runId = await this.events.runOfClientMessage(chatId, clientMessageId)
      if (runId !== null) {
        return { run: await this.runs.get(userId, runId) }
      }

      const active = await this.runs.activeInChat(chatId)
      const waiting = await this.queue.list(chatId)
      if (active.length === 0 && waiting.length === 0) {
        return { run: await this.runs.enqueue(userId, chatId, text, clientMessageId) }
      }

      return { queued: await this.queue.add(userId, chatId, text, clientMessageId, delivery) }
    })

    if ("queued" in result) {
      // In case the chat became free just now; does nothing while it's busy.
      await this.drain(chatId)
      await this.wake()
      return result
    }
    await this.wake()
    return { run: toRunInfo(await this.runs.get(userId, result.run.id)) }
  }

  /**
   * Stop. A queued run is just cancelled; a running one is aborted. A finished
   * one stays as it is. What was still waiting for the agent comes back to you.
   */
  async cancel(userId: string, runId: string): Promise<CancelRunResult> {
    return this.inTurn(async () => {
      const run = await this.runs.get(userId, runId)
      if (run.status !== "queued" && run.status !== "running") {
        return { takenBack: [] }
      }

      const takenBack = await this.queue.clear(userId, run.chatId)
      if (run.status === "queued") {
        await this.runs.finish(run.id, { status: "cancelled", stopReason: "cancelled" })
      } else {
        this.running.get(run.id)?.abort()
      }
      return { takenBack }
    })
  }

  /** The chat goes on where it was cut off, unless something else happened in it since. */
  private async goOn(chatId: string): Promise<void> {
    await this.inTurn(async () => {
      const latest = await this.runs.latestInChat(chatId)
      if (latest?.stopReason === "interrupted") {
        await this.runs.enqueueContinue(latest.userId, chatId)
      }
    })
    await this.wake()
  }

  /** The chat's oldest waiting message gets its run, once nothing else is going there. */
  private async drain(chatId: string): Promise<void> {
    await this.inTurn(async () => {
      const next = (await this.queue.list(chatId))[0]
      if (next === undefined || (await this.runs.activeInChat(chatId)).length > 0) {
        return
      }
      await this.runs.enqueueMessage(next.userId, chatId, next.message, next.clientMessageId, (tx) =>
        this.queue.take(tx, next.id),
      )
      await this.queue.changed(next.userId, chatId)
    })
  }

  /** Starts every run that can start now. */
  private wake(): Promise<void> {
    return this.inTurn(async () => {
      for (const queued of await this.runs.nextToStart()) {
        const run = await this.runs.markRunning(queued.id)
        if (run === null) {
          continue
        }
        const controller = new AbortController()
        this.running.set(run.id, controller)

        // Not awaited: each run goes on by itself. execute() handles its own
        // errors; this catch is only a last safety net.
        this.execute(run, controller).catch((error: unknown) => {
          console.error(`Runner: run ${run.id} broke`, error)
        })
      }
    })
  }

  /** Does `work` once everything before it is done. Never call inTurn inside inTurn: it would wait for itself. */
  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const result = this.turn.then(work)
    this.turn = result.catch(() => {})
    return result
  }

  /** Steps 2–5 above, for one run. */
  private async execute(run: RunRecord, controller: AbortController): Promise<void> {
    /** The messages this run was steered with, by message id. */
    const steered = new Map<string, QueuedRecord>()
    try {
      const agent = await this.agents.get(run.userId, run.agentId)
      // This run's message and everything before it; not messages still queued after it.
      const history = await this.events.messages(run.chatId, run.id)
      const memory = await this.recall(run, history)
      const input = buildRunInput(run, agent, history, this.tools, memory)
      input.history = await this.shorten(run, input, controller.signal)
      input.steering = this.steeringFor(run, steered)

      let stopReason: StopReason = "end_turn"
      for await (const event of this.runtime.run(input, controller.signal)) {
        if (event.type === "message.completed") {
          const record = steered.get(event.message.id)
          if (record !== undefined) {
            await this.queue.delivered(run, record)
            continue
          }
          await this.events.save(run.userId, run.chatId, run.id, {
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
        await this.runs.finish(run.id, { status: "cancelled", stopReason })
      } else {
        await this.runs.finish(run.id, { status: "completed", stopReason })
      }
    } catch (error) {
      await this.finishBroken(run, error, controller.signal.aborted)
    } finally {
      // Whatever happened: stop the model request if it's still going, forget
      // the run's live events, and start what was waiting.
      controller.abort()
      this.events.endLive(run.id)
      this.running.delete(run.id)
      await this.drain(run.chatId).catch((error: unknown) => {
        console.error(`Runner: chat ${run.chatId}'s waiting messages couldn't start`, error)
      })
      await this.wake()
    }
  }

  /** The turn threw: you stopped it, the model was too busy (it goes on in a minute), or it failed. */
  private async finishBroken(run: RunRecord, error: unknown, stopped: boolean): Promise<void> {
    if (stopped) {
      await this.runs.finish(run.id, { status: "cancelled", stopReason: "cancelled" })
      return
    }

    const message = messageOf(error)
    let outcome: RunOutcome = { status: "failed", stopReason: "error", error: message }
    if (isTransient(message) && (await this.runs.mayGoOn(run.chatId, run.id))) {
      try {
        // The job first: if it can't be kept, the run simply failed.
        await this.jobs.at("go-on", run.chatId, new Date(Date.now() + GO_ON_AFTER_MS))
        outcome = {
          status: "failed",
          stopReason: "interrupted",
          error: `The model is too busy right now (${message}). Going on in a minute.`,
        }
      } catch (jobError) {
        console.error(`Runner: run ${run.id} can't go on by itself`, jobError)
      }
    }
    await this.runs.finish(run.id, outcome)
  }

  /** A long chat's older runs as a summary. If summarizing fails, the run reads the whole chat, as before. */
  private async shorten(run: RunRecord, input: RunInput, signal: AbortSignal): Promise<Message[]> {
    if (this.compaction === undefined) {
      return input.history
    }
    const contextWindow = this.contextWindowOf(run.userId, input.provider, input.model)
    const model = { ...input, ...(contextWindow === undefined ? {} : { contextWindow }) }
    try {
      return await this.compaction.history({ chatId: run.chatId, messages: input.history, model }, signal)
    } catch (error) {
      signal.throwIfAborted()
      console.error(`Runner: chat ${run.chatId} couldn't be summarized; reading all of it`, error)
      return input.history
    }
  }

  /** What you say while this run goes. `taken` keeps what was handed over, so each message is given once. */
  private steeringFor(run: RunRecord, taken: Map<string, QueuedRecord>): Steering {
    const notTaken = async () => {
      const steers = await this.queue.steers(run.chatId)
      return steers.filter((record) => !taken.has(record.message.id))
    }
    return {
      onArrive: (listener) => {
        const alarms = this.steerAlarms.get(run.chatId) ?? new Set()
        alarms.add(listener)
        this.steerAlarms.set(run.chatId, alarms)
        return () => {
          alarms.delete(listener)
          if (alarms.size === 0) {
            this.steerAlarms.delete(run.chatId)
          }
        }
      },
      waiting: async () => (await notTaken()).length > 0,
      take: async () => {
        const messages: UserMessage[] = []
        for (const record of await notTaken()) {
          taken.set(record.message.id, record)
          messages.push(record.message)
        }
        return messages
      },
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
