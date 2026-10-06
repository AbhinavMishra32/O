/**
 * What the model sees on each turn.
 *
 *   system prompt = the agent's instructions
 *   history       = the chat so far, ending with the message being answered
 *
 * The agent's memory documents join in Phase 4, together with the memory
 * tools to open them: a list of documents it couldn't read would only
 * confuse it.
 *
 * Uses:    runtime/agent-runtime.ts (RunInput), agents (AgentInfo), @app/protocol
 * Used by: chat/runner.ts
 * Built:   3.5
 */
import type { Message } from "@app/protocol"
import type { AgentInfo } from "../agents/service.ts"
import { InvalidRequestError } from "../errors.ts"
import type { RunInput } from "../runtime/agent-runtime.ts"

export function buildRunInput(userId: string, agent: AgentInfo, history: Message[]): RunInput {
  if (agent.provider === null || agent.model === null) {
    throw new InvalidRequestError(`${agent.name} has no model yet. Pick one on its page.`)
  }

  return {
    userId,
    provider: agent.provider,
    model: agent.model,
    systemPrompt: agent.instructions,
    history,
  }
}
