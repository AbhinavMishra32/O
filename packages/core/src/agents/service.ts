/**
 * Agents: create, list, look up, change and delete them.
 *
 * Every method takes the userId of whoever is asking, and only ever touches
 * that user's agents. Asking for someone else's agent gives "not found", the
 * same as an agent that doesn't exist, so ids reveal nothing.
 *
 * Creating an agent writes four rows (the agent and its three files) in one
 * transaction: either all four are saved, or none are.
 */
import type { DB } from "@app/db"
import { schema } from "@app/db"
import { and, asc, eq } from "drizzle-orm"
import { v7 as uuidv7 } from "uuid"
import { ConflictError, InvalidRequestError, NotFoundError } from "../errors.ts"
import type { ModelsService } from "../models/service.ts"
import type { SettingsService } from "../settings/service.ts"
import { AGENT_FILE_NAMES, type AgentFileName, AgentFiles } from "./files.ts"
import { starterFiles } from "./templates.ts"

/** An agent as the rest of the app sees it. */
export interface AgentInfo {
  id: string
  name: string
  job: string
  provider: string | null
  model: string | null
  status: (typeof schema.AGENT_STATUSES)[number]
  createdAt: Date
  updatedAt: Date
}

export interface NewAgent {
  name: string
  job?: string
  /** Leave both out to use the user's default model. */
  provider?: string
  model?: string
}

/** Only the fields you want to change. */
export interface AgentChanges {
  name?: string
  job?: string
  provider?: string
  model?: string
}

export const MAX_NAME_LENGTH = 40
export const MAX_JOB_LENGTH = 500

/**
 * Letters (any language), digits, spaces, ".", "_" and "-", starting with a
 * letter or digit. Names are used to address agents ("message Researcher"),
 * so they're kept simple.
 */
const NAME_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u

const agentTable = schema.agent
const fileTable = schema.agentFile

export class AgentService {
  private db: DB
  private files: AgentFiles
  private models: ModelsService
  private settings: SettingsService

  constructor(db: DB, models: ModelsService, settings: SettingsService) {
    this.db = db
    this.files = new AgentFiles(db)
    this.models = models
    this.settings = settings
  }

  /** This user's agents, oldest first. */
  list(userId: string): AgentInfo[] {
    return this.db
      .select()
      .from(agentTable)
      .where(eq(agentTable.userId, userId))
      .orderBy(asc(agentTable.createdAt), asc(agentTable.id))
      .all()
      .map(toAgentInfo)
  }

  get(userId: string, agentId: string): AgentInfo {
    const row = this.findOwnAgent(userId, agentId)
    return toAgentInfo(row)
  }

  async create(userId: string, input: NewAgent): Promise<AgentInfo> {
    const name = cleanName(input.name)
    const job = cleanJob(input.job ?? "")
    this.checkNameIsFree(userId, name)

    const model = await this.chooseModel(userId, input.provider, input.model)
    const agentId = newAgentId()
    const files = starterFiles({ agentName: name, job, userName: this.userName(userId) })

    try {
      // All four inserts happen, or none do.
      this.db.transaction((transaction) => {
        transaction
          .insert(agentTable)
          .values({ id: agentId, userId, name, job, provider: model.provider, model: model.model })
          .run()

        for (const fileName of AGENT_FILE_NAMES) {
          transaction.insert(fileTable).values({ agentId, name: fileName, content: files[fileName] }).run()
        }
      })
    } catch (error) {
      // checkNameIsFree ran first, but two requests at the same moment could both
      // pass it. The database's unique index catches the second one.
      if (isUniqueNameViolation(error)) {
        throw new ConflictError(`You already have an agent called ${name}`)
      }
      throw error
    }

    return this.get(userId, agentId)
  }

  async update(userId: string, agentId: string, changes: AgentChanges): Promise<AgentInfo> {
    const current = this.findOwnAgent(userId, agentId)
    const updates: Partial<typeof agentTable.$inferInsert> = { updatedAt: new Date() }

    if (changes.name !== undefined) {
      const name = cleanName(changes.name)
      const onlyCaseChanged = name.toLowerCase() === current.name.toLowerCase()
      if (!onlyCaseChanged) {
        this.checkNameIsFree(userId, name)
      }
      updates.name = name
    }

    if (changes.job !== undefined) {
      updates.job = cleanJob(changes.job)
    }

    if (changes.provider !== undefined || changes.model !== undefined) {
      const model = await this.chooseModel(userId, changes.provider, changes.model)
      updates.provider = model.provider
      updates.model = model.model
    }

    // Renaming doesn't rewrite SOUL.md: you may have edited it. Update it on the agent page if you like.
    this.db.update(agentTable).set(updates).where(eq(agentTable.id, agentId)).run()

    return this.get(userId, agentId)
  }

  /** Deletes the agent. Its files go with it (the foreign key cascades). */
  remove(userId: string, agentId: string) {
    this.findOwnAgent(userId, agentId)
    this.db.delete(agentTable).where(eq(agentTable.id, agentId)).run()
  }

  async readFile(userId: string, agentId: string, fileName: AgentFileName): Promise<string> {
    this.findOwnAgent(userId, agentId)
    return this.files.read(agentId, fileName)
  }

  async writeFile(userId: string, agentId: string, fileName: AgentFileName, content: string) {
    this.findOwnAgent(userId, agentId)
    await this.files.write(agentId, fileName, content)
  }

  /** The agent's row, if it exists and belongs to this user. */
  private findOwnAgent(userId: string, agentId: string) {
    const row = this.db
      .select()
      .from(agentTable)
      .where(and(eq(agentTable.id, agentId), eq(agentTable.userId, userId)))
      .get()

    if (!row) {
      throw new NotFoundError("Agent not found")
    }
    return row
  }

  /** Names are unique per user, ignoring upper/lower case: "researcher" clashes with "Researcher". */
  private checkNameIsFree(userId: string, name: string) {
    for (const agent of this.list(userId)) {
      if (agent.name.toLowerCase() === name.toLowerCase()) {
        throw new ConflictError(`You already have an agent called ${agent.name}`)
      }
    }
  }

  /**
   * Which model the agent should use:
   * - none given: the user's default model, if it's still available, otherwise none;
   * - both given: that model, if this user can use it.
   */
  private async chooseModel(
    userId: string,
    provider: string | undefined,
    model: string | undefined,
  ): Promise<{ provider: string | null; model: string | null }> {
    const available = await this.models.available(userId)

    if (provider === undefined && model === undefined) {
      const defaults = this.settings.get(userId)
      const defaultIsAvailable = available.some(
        (candidate) =>
          candidate.provider === defaults.defaultProvider && candidate.id === defaults.defaultModel,
      )
      if (defaultIsAvailable) {
        return { provider: defaults.defaultProvider, model: defaults.defaultModel }
      }
      return { provider: null, model: null }
    }

    if (provider === undefined || model === undefined) {
      throw new InvalidRequestError("Give both a provider and a model")
    }

    const isAvailable = available.some(
      (candidate) => candidate.provider === provider && candidate.id === model,
    )
    if (!isAvailable) {
      throw new InvalidRequestError("That model isn't available. Connect its provider first.")
    }
    return { provider, model }
  }

  private userName(userId: string): string {
    const user = this.db.select().from(schema.user).where(eq(schema.user.id, userId)).get()
    if (!user) {
      throw new NotFoundError("User not found")
    }
    return user.name
  }
}

/** A new id: a UUIDv7, which is random but sorts in creation order. */
function newAgentId(): string {
  return uuidv7()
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

function cleanJob(job: string): string {
  const trimmed = job.trim()

  if (trimmed.length > MAX_JOB_LENGTH) {
    throw new InvalidRequestError(`The job description can be at most ${MAX_JOB_LENGTH} characters`)
  }
  return trimmed
}

function toAgentInfo(row: typeof agentTable.$inferSelect): AgentInfo {
  return {
    id: row.id,
    name: row.name,
    job: row.job,
    provider: row.provider,
    model: row.model,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

/**
 * Did SQLite refuse an insert because of the unique (user_id, name) index?
 * Drizzle wraps database errors, so the original may be in `cause`.
 */
function isUniqueNameViolation(error: unknown): boolean {
  let current: unknown = error
  while (current instanceof Error) {
    const isSqliteUniqueError = "code" in current && current.code === "SQLITE_CONSTRAINT_UNIQUE"
    if (isSqliteUniqueError && current.message.includes("agent.user_id, agent.name")) {
      return true
    }
    current = current.cause
  }
  return false
}
