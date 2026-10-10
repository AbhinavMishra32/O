/**
 * What the model sees on each turn.
 *
 *   system prompt = the agent's instructions, then its memory: the pinned
 *                   documents, and the paths of the others
 *   history       = the chat so far, ending with the message being answered
 *   tools         = what it can do (the memory tool among them), and where
 *                   it's doing it (whose run, which chat)
 *
 * Memory comes recalled already (the Runner asks for it); this only puts it
 * in place. No memory (it's off, or recall failed): just the instructions.
 *
 * Uses:    runtime/agent-runtime.ts (RunInput), agents (AgentInfo), chat/run-service.ts (RunRecord),
 *          tools/tool.ts, @app/memory (formatPinned), @app/protocol
 * Used by: chat/runner.ts
 * Built:   3.5 · tools 4.1 · memory 4.4
 */
import { formatPinned, type Recalled } from "@app/memory"
import type { Message } from "@app/protocol"
import type { AgentInfo } from "../agents/service.ts"
import { InvalidRequestError } from "../errors.ts"
import type { RunInput } from "../runtime/agent-runtime.ts"
import type { ToolDef } from "../tools/tool.ts"
import type { RunRecord } from "./run-service.ts"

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

  return {
    userId: run.userId,
    provider: agent.provider,
    model: agent.model,
    systemPrompt,
    history,
    tools,
    toolContext: { userId: run.userId, agentId: run.agentId, chatId: run.chatId, runId: run.id },
  }
}
