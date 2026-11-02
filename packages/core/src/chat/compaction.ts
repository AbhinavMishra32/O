/**
 * Summarizing a long chat, so it never outgrows the model's context.
 *
 * Before a run, if what it would read has grown too long, the chat's older
 * runs are summarized by the agent's own model and kept in `chat_summary`.
 * The run then reads the summary, and the newest runs as they are:
 *
 *   run 1 … run 40 │ run 41 … run 46
 *      a summary   │ word for word
 *
 *   compaction.history({ chatId, messages, model }, signal)   → what the run reads
 *
 * Only whole runs are summarized, so a tool call and its result are never
 * split. Each new summary carries the one before it. The chat itself, and what
 * you see in the app, never changes: this is only what the model reads.
 *
 * Uses:    db `chat_summary`, runtime/agent-runtime.ts
 * Used by: chat/runner.ts
 * Built:   5.10
 */
import type { DB } from "@app/db"
import { schema, storable } from "@app/db"
import type { Message } from "@app/protocol"
import { desc, eq } from "drizzle-orm"
import { v7 as uuidv7 } from "uuid"
import type { AgentRuntime, RunInput } from "../runtime/agent-runtime.ts"

const table = schema.chatSummary

/** Past this many characters (about 75,000 tokens), the older runs are summarized. */
export const COMPACT_AT = 300_000

/** How much of that the newest runs, kept word for word, may take. */
const KEEP_SHARE = 0.2

/**
 * Characters a chat may have per token of the model's context. A token is
 * three to four characters; two leaves room for memory, tools and the reply.
 */
const CHARS_PER_CONTEXT_TOKEN = 2

/** How much of a tool call's arguments and of its result goes into the text that's summarized. */
const CALL_CHARS = 600
const RESULT_CHARS = 2_000

const INSTRUCTIONS = `You keep the memory of a long conversation. Write down what's worth remembering from it for whoever carries it on: what was asked and decided, what was done and how it turned out, what's still open, and the names, numbers and links that matter. Plain text, as short as it can be while keeping all of that.`

/** The model that answers in this chat also summarizes it. */
type SummaryModel = Pick<RunInput, "userId" | "provider" | "model" | "toolContext"> & {
  /** In tokens, when it's known. */
  contextWindow?: number
}

export class ChatCompaction {
  private db: DB
  private runtime: AgentRuntime

  constructor(db: DB, runtime: AgentRuntime) {
    this.db = db
    this.runtime = runtime
  }

  /** The latest summary, if there is one, then the messages after it. Summarizes first if they're too long. */
  async history(
    input: { chatId: string; messages: Message[]; model: SummaryModel },
    signal: AbortSignal,
  ): Promise<Message[]> {
    const latest = (
      await this.db
        .select()
        .from(table)
        .where(eq(table.chatId, input.chatId))
        .orderBy(desc(table.id))
        .limit(1)
    )[0]
    let summary = latest?.summary ?? null
    let messages = input.messages
    if (latest !== undefined) {
      messages = messages.filter((message) => runOf(message) > latest.throughRunId)
    }

    const limit = limitFor(input.model.contextWindow)
    if (sizeOf(messages) <= limit) {
      return withSummary(summary, messages)
    }

    // The newest runs stay, always at least the last one.
    const runs = byRun(messages)
    let firstKept = runs.length - 1
    let kept = sizeOf(runs[firstKept]?.messages ?? [])
    while (firstKept > 0) {
      kept += sizeOf(runs[firstKept - 1]?.messages ?? [])
      if (kept > limit * KEEP_SHARE) {
        break
      }
      firstKept--
    }
    const older = runs.slice(0, firstKept)
    const throughRunId = older.at(-1)?.runId
    if (throughRunId === undefined) {
      return withSummary(summary, messages)
    }

    const olderMessages = older.flatMap((run) => run.messages)
    summary = await this.summarize(summary, olderMessages, input.model, signal)
    await this.db.insert(table).values({ id: uuidv7(), chatId: input.chatId, throughRunId, summary })
    return withSummary(
      summary,
      runs.slice(firstKept).flatMap((run) => run.messages),
    )
  }

  private async summarize(
    before: string | null,
    messages: Message[],
    model: SummaryModel,
    signal: AbortSignal,
  ): Promise<string> {
    let conversation = transcriptOf(messages)
    if (before !== null) {
      conversation = `What was remembered before:\n${before}\n\n${conversation}`
    }

    const input: RunInput = {
      userId: model.userId,
      provider: model.provider,
      model: model.model,
      systemPrompt: INSTRUCTIONS,
      history: [{ id: uuidv7(), role: "user", content: conversation }],
      tools: [],
      toolContext: model.toolContext,
      thinking: "low",
    }
    let summary = ""
    for await (const event of this.runtime.run(input, signal)) {
      if (event.type === "message.completed" && event.message.role === "assistant") {
        summary += event.message.content ?? ""
      }
    }
    // Stopped halfway: half a summary would lose the rest for good.
    signal.throwIfAborted()
    if (summary.trim() === "") {
      throw new Error("The model wrote an empty summary.")
    }
    return storable(summary.trim())
  }
}

/** How long a chat may get before it's summarized: less for a model with a small context. */
function limitFor(contextWindow: number | undefined): number {
  if (contextWindow === undefined || contextWindow <= 0) {
    return COMPACT_AT
  }
  return Math.min(COMPACT_AT, contextWindow * CHARS_PER_CONTEXT_TOKEN)
}

/** The summary stands where the runs it covers were: first. */
function withSummary(summary: string | null, messages: Message[]): Message[] {
  if (summary === null) {
    return messages
  }
  const content = `(A summary of the earlier part of this chat, written by you to remember it.)\n\n${summary}`
  return [{ id: uuidv7(), role: "user", content }, ...messages]
}

function runOf(message: Message): string {
  return String(message.metadata?.runId ?? "")
}

function sizeOf(messages: Message[]): number {
  let size = 0
  for (const message of messages) {
    size += JSON.stringify(message).length
  }
  return size
}

function byRun(messages: Message[]): { runId: string; messages: Message[] }[] {
  const runs: { runId: string; messages: Message[] }[] = []
  for (const message of messages) {
    const last = runs.at(-1)
    if (last?.runId === runOf(message)) {
      last.messages.push(message)
    } else {
      runs.push({ runId: runOf(message), messages: [message] })
    }
  }
  return runs
}

/** The conversation as text: who said what, what was called and what came back. Not the thinking. */
function transcriptOf(messages: Message[]): string {
  const lines: string[] = []
  for (const message of messages) {
    if (message.role === "user") {
      lines.push(`User: ${message.content}`)
    }
    if (message.role === "assistant") {
      if (message.content) {
        lines.push(`Agent: ${message.content}`)
      }
      for (const call of message.toolCalls ?? []) {
        lines.push(`Agent called ${call.function.name}(${call.function.arguments.slice(0, CALL_CHARS)})`)
      }
    }
    if (message.role === "tool") {
      lines.push(`Result: ${message.content.slice(0, RESULT_CHARS)}`)
    }
  }
  return lines.join("\n")
}
