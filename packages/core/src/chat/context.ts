/**
 * What the model sees on each turn.
 *
 *   system prompt = the agent's instructions
 *                 + the names of its memory documents (their contents are
 *                   read on demand with memory tools, from Phase 4)
 *   history       = the chat so far, ending with the message being answered
 *
 * Uses:    runtime/agent-runtime.ts (RunInput), agents (AgentInfo, MemorySummary), @app/protocol
 * Used by: chat/runner.ts
 * Built:   3.5
 */
import type { Message } from "@app/protocol"
import type { MemorySummary } from "../agents/memory.ts"
import type { AgentInfo } from "../agents/service.ts"
import type { RunInput } from "../runtime/agent-runtime.ts"

export function buildRunInput(
  _userId: string,
  _agent: AgentInfo,
  _memory: MemorySummary[],
  _history: Message[],
): RunInput {
  throw new Error("not built yet: 3.5")
}
