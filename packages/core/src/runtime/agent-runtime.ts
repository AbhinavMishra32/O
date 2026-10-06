/**
 * Swap point #1: the agent loop.
 *
 * The runner hands over everything the model needs for one turn and gets back
 * a stream of events: AG-UI's streaming events for the reply's thinking and
 * text, each finished message, and why it stopped. How that happens (which
 * library, which API) is hidden behind this interface. Today it's pi (PiRuntime); swapping it means writing
 * one new class.
 *
 * Uses:    @app/protocol (Message, AssistantMessage, ReasoningMessage, LiveEventData, StopReason)
 * Used by: chat/runner.ts
 * Built:   3.1
 */
import type { AssistantMessage, LiveEventData, Message, ReasoningMessage, StopReason } from "@app/protocol"

/** Everything one turn needs. */
export interface RunInput {
  /** Whose connected providers (API keys, subscriptions) pay for this turn. */
  userId: string
  provider: string
  model: string
  /** The agent's instructions, plus the list of its memory documents. */
  systemPrompt: string
  /** The whole chat so far, ending with the message being answered. */
  history: Message[]
}

/**
 * What comes back while the turn runs.
 *
 * The live events (AG-UI's TEXT_MESSAGE_* and REASONING_MESSAGE_*) are the
 * same ones the apps receive. Each time one of the reply's messages ends,
 * `message.completed` carries it in full (its thinking, or its text).
 * `finished` is always the last event.
 */
export type RuntimeEvent =
  | LiveEventData
  | { type: "message.completed"; message: AssistantMessage | ReasoningMessage }
  | { type: "finished"; stopReason: StopReason }

export interface AgentRuntime {
  /**
   * Runs one turn. Aborting `signal` (Stop) cancels the model request; the
   * runtime then sends what it has so far and finishes with "cancelled".
   * Throws if the turn fails (no credentials, provider down…).
   */
  run(input: RunInput, signal: AbortSignal): AsyncIterable<RuntimeEvent>
}
