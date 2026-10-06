/**
 * The agent loop, done by pi (@earendil-works/pi-agent-core).
 *
 * The only file in O that knows pi's agent. It turns a RunInput into a pi
 * Agent (system prompt, model, history), runs it, and translates pi's events
 * into ours:
 *
 *   pi message_start                 → message.started
 *   pi message_update (text_delta)   → text.delta
 *   pi message_update (thinking_…)   → thinking.delta
 *   pi message_end                   → message.completed
 *   pi agent_end                     → finished
 *
 * Model credentials come from ModelsService.forUser(userId), the same models
 * the rest of the app already uses.
 *
 * Uses:    runtime/agent-runtime.ts, models/service.ts, pi
 * Used by: index.ts (created once), chat/runner.ts (through AgentRuntime)
 * Built:   3.1
 */
import type { ModelsService } from "../models/service.ts"
import type { AgentRuntime, RunInput, RuntimeEvent } from "./agent-runtime.ts"

export class PiRuntime implements AgentRuntime {
  private models: ModelsService

  constructor(models: ModelsService) {
    this.models = models
  }

  run(_input: RunInput, _signal: AbortSignal): AsyncIterable<RuntimeEvent> {
    throw new Error("not built yet: 3.1")
  }
}
