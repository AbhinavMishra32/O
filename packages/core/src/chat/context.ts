/**
 * What the model sees on each turn.
 *
 *   system prompt = the agent's instructions
 *   history       = the chat so far, ending with the message being answered
 *   tools         = what it can do, and where it's doing it (whose run, which chat)
 *
 * The agent's memory joins in 4.4: its documents pinned in the system
 * prompt, and the memory tool to change them.
 *
 * Uses:    runtime/agent-runtime.ts (RunInput), agents (AgentInfo), chat/run-service.ts (RunRecord),
 *          tools/tool.ts, @app/protocol
 * Used by: chat/runner.ts
 * Built:   3.5 · tools 4.1
 */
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
): RunInput {
  if (agent.provider === null || agent.model === null) {
    throw new InvalidRequestError(`${agent.name} has no model yet. Pick one on its page.`)
  }

  return {
    userId: run.userId,
    provider: agent.provider,
    model: agent.model,
    systemPrompt: agent.instructions,
    history,
    tools,
    toolContext: { userId: run.userId, agentId: run.agentId, chatId: run.chatId, runId: run.id },
  }
}
