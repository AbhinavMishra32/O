/**
 * The model memory thinks with: pulling facts out of a chat, summarising an
 * episode, judging a run.
 *
 * Memory doesn't know pi or O's providers; it asks through this interface,
 * and O implements it (PiMemoryModel, Phase 11) with the user's own
 * connected models.
 *
 * Declared now so the contract is complete; nothing calls it in Phase 4,
 * where the agent writes its memory itself.
 *
 * Uses:    nothing
 * Used by: parts that learn by themselves (Phase 11)
 * Built:   4.0 (the interface) · O's implementation in Phase 11
 */

export interface MemoryModelRequest {
  /** What to do, e.g. "List the user's stated preferences." */
  instructions: string
  /** What to do it on, e.g. the new messages. */
  input: string
  /** The JSON Schema the answer must match. */
  schema: object
}

export interface MemoryModel {
  /** One call to the user's memory model. Answers with JSON matching `request.schema`. */
  generateJson(userId: string, request: MemoryModelRequest): Promise<unknown>
}
