/**
 * The agent's folder on disk: its "home".
 *
 *   <dataDir>/users/<userId>/agents/<agentId>/
 *     SOUL.md      who it is and how it works
 *     USER.md      what it knows about its user
 *     MEMORY.md    what it has learned
 *     skills/      its own skills (used from Phase 4)
 *
 * Everything a user owns sits under users/<userId>/, so one user's agents can
 * never end up in another user's folder.
 *
 * Safety: we never build a path from text a user typed. Ids must look like ids,
 * and file names must be one of the three above. A final check makes sure the
 * path really is inside the agent's folder.
 */
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { join, resolve, sep } from "node:path"
import { InvalidRequestError, NotFoundError } from "../errors.ts"

/** The text files every agent has. */
export const AGENT_FILES = ["SOUL.md", "USER.md", "MEMORY.md"] as const
export type AgentFileName = (typeof AGENT_FILES)[number]

/**
 * These files are read into the agent's prompt on every turn (Phase 3), so they
 * can't grow forever. 100 KB is a long document, but a small part of a prompt.
 */
export const MAX_AGENT_FILE_BYTES = 100_000

/** Letters, digits, "-" and "_". Our ids (UUIDs, Better Auth ids) always match; "../" never does. */
const SAFE_ID = /^[A-Za-z0-9_-]+$/

export function isAgentFileName(name: string): name is AgentFileName {
  return AGENT_FILES.includes(name as AgentFileName)
}

export class AgentHomes {
  private usersDir: string

  constructor(dataDir: string) {
    this.usersDir = resolve(dataDir, "users")
  }

  /** Makes the folder with its starting files. Fails if the folder already exists. */
  async create(userId: string, agentId: string, files: Record<AgentFileName, string>) {
    const folder = this.folderFor(userId, agentId)

    // Create the parent folders, then the agent's own folder. `recursive: false`
    // makes the last step fail if it already exists, so we never mix two agents.
    await mkdir(join(folder, ".."), { recursive: true })
    await mkdir(folder, { recursive: false })
    await mkdir(join(folder, "skills"))

    for (const fileName of AGENT_FILES) {
      await writeFileSafely(join(folder, fileName), files[fileName])
    }
  }

  async readFile(userId: string, agentId: string, fileName: AgentFileName): Promise<string> {
    const path = this.filePath(userId, agentId, fileName)

    try {
      return await readFile(path, "utf8")
    } catch (error) {
      if (isFileMissing(error)) {
        throw new NotFoundError(`${fileName} not found`)
      }
      throw error
    }
  }

  async writeFile(userId: string, agentId: string, fileName: AgentFileName, content: string) {
    const size = Buffer.byteLength(content, "utf8")
    if (size > MAX_AGENT_FILE_BYTES) {
      throw new InvalidRequestError(`${fileName} is too long (${size} bytes, max ${MAX_AGENT_FILE_BYTES})`)
    }

    const path = this.filePath(userId, agentId, fileName)
    await writeFileSafely(path, content)
  }

  /** Deletes the folder and everything in it. Does nothing if it's already gone. */
  async remove(userId: string, agentId: string) {
    const folder = this.folderFor(userId, agentId)
    await rm(folder, { recursive: true, force: true })
  }

  /** <dataDir>/users/<userId>/agents/<agentId>, after checking both ids. */
  folderFor(userId: string, agentId: string): string {
    if (!SAFE_ID.test(userId) || !SAFE_ID.test(agentId)) {
      throw new InvalidRequestError("Invalid id")
    }

    const folder = join(this.usersDir, userId, "agents", agentId)

    // Belt and braces: the result must still be inside the users folder.
    if (!folder.startsWith(this.usersDir + sep)) {
      throw new InvalidRequestError("Invalid id")
    }
    return folder
  }

  private filePath(userId: string, agentId: string, fileName: AgentFileName): string {
    // The type already limits fileName, but values can come from a URL at runtime, so check again.
    if (!isAgentFileName(fileName)) {
      throw new InvalidRequestError(`Unknown file: ${fileName}`)
    }
    return join(this.folderFor(userId, agentId), fileName)
  }
}

/**
 * Writes to a temporary file first, then renames it into place. A rename is
 * all-or-nothing, so if the server crashes halfway through writing, the old
 * file is still there intact instead of half of the new one.
 */
async function writeFileSafely(path: string, content: string) {
  const temporaryPath = `${path}.tmp`
  await writeFile(temporaryPath, content, "utf8")
  await rename(temporaryPath, path)
}

function isFileMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT"
}
