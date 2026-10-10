/**
 * Swap point #1: the agent loop.
 *
 * The runner hands over everything the model needs for one turn (and the
 * tools it may use) and gets back a stream of events: AG-UI's streaming
 * events for the reply's thinking, text and tool calls, each finished
 * message (tool results included), and why it stopped. How that happens (which
 * library, which API) is hidden behind this interface. Today it's pi (PiRuntime); swapping it means writing
 * one new class.
 *
 * Uses:    @app/protocol (Message, AssistantMessage, ReasoningMessage, ToolMessage, LiveEventData, StopReason),
 *          tools/tool.ts
 * Used by: chat/runner.ts
 * Built:   3.1 · tools 4.1
 */
import type {
  AssistantMessage,
  LiveEventData,
  Message,
  ReasoningMessage,
  StopReason,
  ToolMessage,
} from "@app/protocol"
import type { ToolContext, ToolDef } from "../tools/tool.ts"

/** Everything one turn needs. */
export interface RunInput {
  /** Whose connected providers (API keys, subscriptions) pay for this turn. */
  userId: string
  provider: string
  model: string
  /** The agent's instructions (and, from 4.4, its pinned memory). */
  systemPrompt: string
  /** The whole chat so far, ending with the message being answered. */
  history: Message[]
  /** What the agent can do this turn. May be empty. */
  tools: ToolDef<unknown>[]
  /** Handed to every tool call, together with the run's signal and a way to show progress. */
  toolContext: Omit<ToolContext, "signal" | "progress">
}

/**
 * What comes back while the turn runs.
 *
 * The live events (AG-UI's TEXT_MESSAGE_*, REASONING_MESSAGE_* and
 * TOOL_CALL_*) are the same ones the apps receive. Each time one of the
 * reply's messages ends, `message.completed` carries it in full: its
 * thinking, its text, a tool call, or a tool's result.
 * `finished` is always the last event.
 */
export type RuntimeEvent =
  | LiveEventData
  | { type: "message.completed"; message: AssistantMessage | ReasoningMessage | ToolMessage }
  | { type: "finished"; stopReason: StopReason }

export interface AgentRuntime {
  /**
   * Runs one turn. Aborting `signal` (Stop) cancels the model request; the
   * runtime then sends what it has so far and finishes with "cancelled".
   * Throws if the turn fails (no credentials, provider down…).
   */
  run(input: RunInput, signal: AbortSignal): AsyncIterable<RuntimeEvent>
}
