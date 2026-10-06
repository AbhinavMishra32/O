/**
 * Swap point #1: the agent loop.
 *
 * The runner hands over everything the model needs for one turn and gets back
 * a stream of events: the reply starting, its words, its thinking, and the
 * finished message. How that happens (which library, which API) is hidden
 * behind this interface. Today it's pi (PiRuntime); swapping it means writing
 * one new class.
 *
 * Uses:    @app/protocol (Message, AssistantMessage, LiveEventData, StopReason)
 * Used by: chat/runner.ts
 * Built:   3.1
 */
import type { AssistantMessage, LiveEventData, Message, StopReason } from "@app/protocol"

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
 * The live events (message.started, text.delta, thinking.delta) are the same
 * ones the apps receive. `message.completed` carries the finished reply, and
 * `finished` is always the last event.
 */
export type RuntimeEvent =
  | LiveEventData
  | { type: "message.completed"; message: AssistantMessage }
  | { type: "finished"; stopReason: StopReason }

export interface AgentRuntime {
  /**
   * Runs one turn. Aborting `signal` (Stop) cancels the model request; the
   * runtime then sends what it has so far and finishes with "cancelled".
   * Throws if the turn fails (no credentials, provider down…).
   */
  run(input: RunInput, signal: AbortSignal): AsyncIterable<RuntimeEvent>
}
