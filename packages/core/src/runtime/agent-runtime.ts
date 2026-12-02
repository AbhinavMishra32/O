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
 * Built:   3.1 · tools 4.1 · steering 3.7
 */
import type {
  AssistantMessage,
  LiveEventData,
  Message,
  ReasoningMessage,
  StopReason,
  ToolMessage,
  UserMessage,
} from "@app/protocol"
import type { ToolContext, ToolDef } from "../tools/tool.ts"
import type { SteerWaiting } from "./steer-cut.ts"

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
  toolContext: Omit<ToolContext, "signal" | "progress" | "show">
  /** How hard a model that can think thinks. Left out: the usual. */
  thinking?: "low"
  /** What you say while the agent works. Left out: nobody can steer this turn. */
  steering?: Steering
}

/** How your messages reach a turn that's already going. */
export interface Steering extends SteerWaiting {
  /** The messages waiting now. Each is handed over once; it comes back as message.completed when the model reads it. */
  take(): Promise<UserMessage[]>
}

/**
 * What comes back while the turn runs.
 *
 * The live events (AG-UI's TEXT_MESSAGE_*, REASONING_MESSAGE_* and
 * TOOL_CALL_*) are the same ones the apps receive. Each time one of the
 * reply's messages ends, `message.completed` carries it in full: its
 * thinking, its text, a tool call, or a tool's result. So does each message you
 * steered with, at the point where the model read it.
 * `finished` is always the last event.
 */
export type RuntimeEvent =
  | LiveEventData
  | { type: "message.completed"; message: AssistantMessage | ReasoningMessage | ToolMessage | UserMessage }
  | { type: "finished"; stopReason: StopReason }

export interface AgentRuntime {
  /**
   * Runs one turn. Aborting `signal` (Stop) cancels the model request; the
   * runtime then sends what it has so far and finishes with "cancelled".
   * Throws if the turn fails (no credentials, provider down…).
   */
  run(input: RunInput, signal: AbortSignal): AsyncIterable<RuntimeEvent>
}
