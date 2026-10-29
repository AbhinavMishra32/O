/**
 * Agents: create, list, look up, change and delete them.
 *
 * An agent is a definition: a name, a description, instructions (its system
 * prompt) and a model. The user writes all of it; nothing is generated.
 *
 * Every method takes the userId of whoever is asking, and only ever touches
 * that user's agents. Asking for someone else's agent gives "not found", the
 * same as an agent that doesn't exist, so ids reveal nothing.
 */
import type { DB } from "@app/db"
import { schema } from "@app/db"
import { and, asc, eq } from "drizzle-orm"
import { v7 as uuidv7 } from "uuid"
import { ConflictError, InvalidRequestError, NotFoundError } from "../errors.ts"
import type { ModelsService } from "../models/service.ts"

/** An agent as the rest of the app sees it. */
export interface AgentInfo {
  id: string
  name: string
  description: string
  instructions: string
  provider: string | null
  model: string | null
  createdAt: Date
  updatedAt: Date
}

export interface NewAgent {
  name: string
  description?: string
  instructions?: string
  /** Give both, or neither (no model yet). */
  provider?: string
  model?: string
}

/** Only the fields you want to change. */
export interface AgentChanges {
  name?: string
  description?: string
  instructions?: string
  provider?: string
  model?: string
}

export const MAX_NAME_LENGTH = 40
export const MAX_DESCRIPTION_LENGTH = 300
/** Instructions are sent to the model on every turn (Phase 3), so they can't grow forever. */
export const MAX_INSTRUCTIONS_BYTES = 100_000

/**
 * Letters (any language), digits, spaces, ".", "_" and "-", starting with a
 * letter or digit. Names are used to address agents ("message Researcher"),
 * so they're kept simple.
 */
const NAME_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u

const table = schema.agent

export class AgentService {
  private db: DB
  private models: ModelsService

  constructor(db: DB, models: ModelsService) {
    this.db = db
    this.models = models
  }

  /** This user's agents, oldest first. */
  async list(userId: string): Promise<AgentInfo[]> {
    const rows = await this.db
      .select()
      .from(table)
      .where(eq(table.userId, userId))
      .orderBy(asc(table.createdAt), asc(table.id))

    const agents: AgentInfo[] = []
    for (const row of rows) {
      agents.push(toAgentInfo(row))
    }
    return agents
  }

  async get(userId: string, agentId: string): Promise<AgentInfo> {
    const row = await this.findOwnAgent(userId, agentId)
    return toAgentInfo(row)
  }

  async create(userId: string, input: NewAgent): Promise<AgentInfo> {
    const name = cleanName(input.name)
    const description = cleanDescription(input.description ?? "")
    const instructions = cleanInstructions(input.instructions ?? "")
    await this.checkNameIsFree(userId, name)

    const model = await this.checkModel(userId, input.provider, input.model)
    const agentId = uuidv7()

    try {
      await this.db.insert(table).values({
        id: agentId,
        userId,
        name,
        description,
        instructions,
        provider: model.provider,
        model: model.model,
      })
    } catch (error) {
      // checkNameIsFree ran first, but two requests at the same moment could both
      // pass it. The database's unique index catches the second one.
      if (isUniqueNameViolation(error)) {
        throw new ConflictError(`You already have an agent called ${name}`)
      }
      throw error
    }

    return await this.get(userId, agentId)
  }

  async update(userId: string, agentId: string, changes: AgentChanges): Promise<AgentInfo> {
    const current = await this.findOwnAgent(userId, agentId)
    const updates: Partial<typeof table.$inferInsert> = { updatedAt: new Date() }

    if (changes.name !== undefined) {
      const name = cleanName(changes.name)
      const onlyCaseChanged = name.toLowerCase() === current.name.toLowerCase()
      if (!onlyCaseChanged) {
        await this.checkNameIsFree(userId, name)
      }
      updates.name = name
    }

    if (changes.description !== undefined) {
      updates.description = cleanDescription(changes.description)
    }

    if (changes.instructions !== undefined) {
      updates.instructions = cleanInstructions(changes.instructions)
    }

    if (changes.provider !== undefined || changes.model !== undefined) {
      const model = await this.checkModel(userId, changes.provider, changes.model)
      updates.provider = model.provider
      updates.model = model.model
    }

    await this.db.update(table).set(updates).where(eq(table.id, agentId))

    return await this.get(userId, agentId)
  }

  /** Deletes the agent. Its memory goes with it (the foreign key cascades). */
  async remove(userId: string, agentId: string) {
    await this.findOwnAgent(userId, agentId)
    await this.db.delete(table).where(eq(table.id, agentId))
  }

  /**
   * Throws "not found" unless the agent exists and belongs to this user.
   * Other services (like MemoryService) call this before touching an agent's data.
   */
  async checkOwnership(userId: string, agentId: string) {
    await this.findOwnAgent(userId, agentId)
  }

  /** The agent's row, if it exists and belongs to this user. */
  private async findOwnAgent(userId: string, agentId: string) {
    const row = (
      await this.db
        .select()
        .from(table)
        .where(and(eq(table.id, agentId), eq(table.userId, userId)))
        .limit(1)
    )[0]

    if (!row) {
      throw new NotFoundError("Agent not found")
    }
    return row
  }

  /** Names are unique per user, ignoring upper/lower case: "researcher" clashes with "Researcher". */
  private async checkNameIsFree(userId: string, name: string) {
    for (const agent of await this.list(userId)) {
      if (agent.name.toLowerCase() === name.toLowerCase()) {
        throw new ConflictError(`You already have an agent called ${agent.name}`)
      }
    }
  }

  /**
   * Neither given: no model yet. Both given: it must be a model this user can
   * use right now (its provider is connected). Only one given: an error.
   */
  private async checkModel(
    userId: string,
    provider: string | undefined,
    model: string | undefined,
  ): Promise<{ provider: string | null; model: string | null }> {
    if (provider === undefined && model === undefined) {
      return { provider: null, model: null }
    }

    if (provider === undefined || model === undefined) {
      throw new InvalidRequestError("Give both a provider and a model")
    }

    const available = await this.models.available(userId)
    const isAvailable = available.some(
      (candidate) => candidate.provider === provider && candidate.id === model,
    )
    if (!isAvailable) {
      throw new InvalidRequestError("That model isn't available. Connect its provider first.")
    }
    return { provider, model }
  }
}

function cleanName(name: string): string {
  const trimmed = name.trim()

  if (trimmed === "") {
    throw new InvalidRequestError("Give the agent a name")
  }
  if (trimmed.length > MAX_NAME_LENGTH) {
    throw new InvalidRequestError(`Names can be at most ${MAX_NAME_LENGTH} characters`)
  }
  if (!NAME_PATTERN.test(trimmed)) {
    throw new InvalidRequestError("Names can use letters, numbers, spaces, '.', '_' and '-'")
  }
  return trimmed
}

function cleanDescription(description: string): string {
  const trimmed = description.trim()

  if (trimmed.length > MAX_DESCRIPTION_LENGTH) {
    throw new InvalidRequestError(`The description can be at most ${MAX_DESCRIPTION_LENGTH} characters`)
  }
  return trimmed
}

function cleanInstructions(instructions: string): string {
  const size = Buffer.byteLength(instructions, "utf8")
  if (size > MAX_INSTRUCTIONS_BYTES) {
    throw new InvalidRequestError(`Instructions are too long (${size} bytes, max ${MAX_INSTRUCTIONS_BYTES})`)
  }
  return instructions
}

function toAgentInfo(row: typeof table.$inferSelect): AgentInfo {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    instructions: row.instructions,
    provider: row.provider,
    model: row.model,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

/**
 * Did Postgres refuse an insert because of the unique (user_id, name) index?
 * Drizzle wraps database errors, so the original may be in `cause`.
 */
function isUniqueNameViolation(error: unknown): boolean {
  let current: unknown = error
  while (current instanceof Error) {
    // 23505 is Postgres's "unique violation"; it names the index.
    const isUniqueError = "code" in current && current.code === "23505"
    if (isUniqueError && "constraint" in current && current.constraint === "agent_user_name") {
      return true
    }
    current = current.cause
  }
  return false
}
