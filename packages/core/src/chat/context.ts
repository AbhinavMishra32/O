/**
 * What the model sees on each turn.
 *
 *   system prompt = the agent's instructions, then its memory: the pinned
 *                   documents, and the paths of the others
 *   history       = the chat so far, ending with the message being answered
 *   tools         = what it can do (the memory tool among them), and where
 *                   it's doing it (whose run, which chat)
 *
 * A run with no message of its own goes on where the last one was cut off (a
 * restart, a busy model). The model needs something to answer, so it gets a
 * short note saying that. The note isn't saved, and you never see it.
 *
 * Memory comes recalled already (the Runner asks for it); this only puts it
 * in place. No memory (it's off, or recall failed): just the instructions.
 *
 * Uses:    runtime/agent-runtime.ts (RunInput), agents (AgentInfo), chat/run-service.ts (RunRecord),
 *          tools/tool.ts, @app/memory (formatPinned), @app/protocol
 * Used by: chat/runner.ts
 * Built:   3.5 · tools 4.1 · memory 4.4 · going on 5.10
 */
import { formatPinned, type Recalled } from "@app/memory"
import type { Message } from "@app/protocol"
import type { AgentInfo } from "../agents/service.ts"
import { InvalidRequestError } from "../errors.ts"
import type { RunInput } from "../runtime/agent-runtime.ts"
import type { ToolDef } from "../tools/tool.ts"
import type { RunRecord } from "./run-service.ts"

const GO_ON_NOTE =
  "(System) You were cut off partway through your last reply. Carry on from where it stopped, without repeating what's already there and without mentioning this."

export function buildRunInput(
  run: RunRecord,
  agent: AgentInfo,
  history: Message[],
  tools: ToolDef<unknown>[],
  /** What recall found. Undefined only when memory is off or recall failed; empty memory is still recalled. */
  memory?: Recalled,
): RunInput {
  if (agent.provider === null || agent.model === null) {
    throw new InvalidRequestError(`${agent.name} has no model yet. Pick one on its page.`)
  }

  // Memory on: its section, even with nothing saved yet ("Nothing yet…"),
  // so the agent knows it can remember. Memory off: just the instructions.
  let systemPrompt = agent.instructions
  if (memory) {
    systemPrompt = `${agent.instructions.trim()}\n\n${formatPinned(memory.pinned, memory.listed)}`.trim()
  }

  const messages = [...history]
  if (!history.some((message) => message.metadata?.runId === run.id)) {
    messages.push({ id: `go-on:${run.id}`, role: "user", content: GO_ON_NOTE })
  }

  return {
    userId: run.userId,
    provider: agent.provider,
    model: agent.model,
    systemPrompt,
    history: messages,
    tools,
    toolContext: { userId: run.userId, agentId: run.agentId, chatId: run.chatId, runId: run.id },
  }
}
