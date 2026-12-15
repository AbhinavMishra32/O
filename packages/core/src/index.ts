/**
 * The brain of O. The server creates one `Core` at startup and calls into it
 * from its routes. Nothing in here knows about HTTP.
 *
 *   core.agents     each user's agents: name, description, instructions, model
 *   core.memory     your memory documents, for the Memory page
 *   core.chats      conversations with an agent
 *   core.runs       one turn each: the queue, and every run's status
 *   core.events     the record of every chat, and the live push to the apps
 *   core.runner     answers messages: queues runs, runs the agent loop, Stop
 *   core.queue      messages waiting for an agent that's working
 *   core.jobs       work due later, kept in the database
 *   core.computers  each user's computers: their cloud computer and desktops
 *   core.browserCookies  the browser sign-ins a user's agents share
 *   core.films           the files of the web pages agents used, to play them again
 *   core.hub        the computers connected now, and requests to them
 *   core.machines   cloud computers started when needed, stopped when idle
 *   core.models     providers, API keys, which models a user can use
 *   core.logins     subscription sign-in (ChatGPT, Claude, Copilot)
 *   core.settings   per-user preferences
 */
import { resolve } from "node:path"
import { type DB, openDb } from "@app/db"
import { CoreDocsPart } from "@app/memory"
import { AgentService } from "./agents/service.ts"
import { ChatService } from "./chat/chat-service.ts"
import { ChatCompaction } from "./chat/compaction.ts"
import { EventLog } from "./chat/event-log.ts"
import { FilmPieces } from "./chat/film-pieces.ts"
import { MessageQueue } from "./chat/message-queue.ts"
import { RunService } from "./chat/run-service.ts"
import { Runner } from "./chat/runner.ts"
import { BrowserCookieService } from "./computers/browser-cookies.ts"
import { CloudMachines, type CloudSetup } from "./computers/cloud-machines.ts"
import { ComputerHub } from "./computers/hub.ts"
import { ComputerService } from "./computers/service.ts"
import { readOrCreateDeviceId } from "./device-id.ts"
import { Jobs } from "./jobs/jobs.ts"
import { createMemory, DEFAULT_MEMORY_CONFIG, type MemoryConfig } from "./memory/create-memory.ts"
import { MemoryService } from "./memory/memory-service.ts"
import { LoginService } from "./models/logins.ts"
import { ModelsService } from "./models/service.ts"
import { PiRuntime } from "./runtime/pi-runtime.ts"
import { SettingsService } from "./settings/service.ts"
import { createBrowserTool } from "./tools/browser-tool.ts"
import { CloudComputer } from "./tools/cloud-computer.ts"
import { createCountdownTool } from "./tools/countdown-tool.ts"
import { createFileTools } from "./tools/file-tools.ts"
import { createMemoryTool } from "./tools/memory-tool.ts"
import { createShellTool } from "./tools/shell-tool.ts"
import type { ToolDef } from "./tools/tool.ts"
import { Cipher } from "./vault/cipher.ts"

export interface CoreOptions {
  /** Folder for O's data, e.g. ~/.o. The database is in it too, unless there's a databaseUrl. */
  dataDir: string
  /** A Postgres server to use instead (hosting), or "memory:" (tests). */
  databaseUrl?: string
  /** Encrypts saved credentials. Must be at least 32 characters. */
  secretKey: string
  /** Which memory parts are on. Every built one, unless told otherwise (the evals compare configurations). */
  memory?: MemoryConfig
  /** How cloud computers are booted. Leave it out and there are none (agents can't use a cloud computer). */
  computers?: CloudSetup
}

export interface Core {
  dataDir: string
  db: DB
  agents: AgentService
  memory: MemoryService
  chats: ChatService
  runs: RunService
  events: EventLog
  runner: Runner
  queue: MessageQueue
  jobs: Jobs
  computers: ComputerService
  /** The browser's sign-ins, shared by a user's agents (5.6). */
  browserCookies: BrowserCookieService
  films: FilmPieces
  hub: ComputerHub
  machines: CloudMachines
  models: ModelsService
  logins: LoginService
  settings: SettingsService
}

export async function createCore(options: CoreOptions): Promise<Core> {
  const dataDir = resolve(options.dataDir)
  const db = await openDb({ dataDir, ...(options.databaseUrl ? { url: options.databaseUrl } : {}) })
  const cipher = new Cipher(options.secretKey)

  const models = new ModelsService(db, cipher)
  await models.live.restore()
  const logins = new LoginService(models, readOrCreateDeviceId(dataDir))
  const settings = new SettingsService(db)
  const agents = new AgentService(db, models)
  // Memory (Phase 4): what agents remember.
  const agentMemory = createMemory(db, options.memory ?? DEFAULT_MEMORY_CONFIG)

  // Chat (Phase 3): see docs/phase-3-chat.md for how these connect.
  const events = new EventLog(db)
  const chats = new ChatService(db, agents, events)
  const runs = new RunService(db, chats, events)
  const queue = new MessageQueue(db, chats, events)
  const jobs = new Jobs(db, options.databaseUrl)
  // The Memory page works on the documents even when agents don't use them (memory off).
  const memory = new MemoryService(agentMemory.coreDocs ?? new CoreDocsPart(db), agents, runs)
  const runtime = new PiRuntime(models)

  // Computers (Phase 5): where agents work. See docs/phase-5-computers.md.
  const computers = new ComputerService(db)
  const browserCookies = new BrowserCookieService(db, cipher)
  const hub = new ComputerHub()
  const machines = new CloudMachines(computers, hub, options.computers ?? null)

  // Every agent gets the same tools for now: memory, when it's on; the shell,
  // files and browser, when cloud computers are set up; and the countdown, for
  // trying tools out.
  const tools: ToolDef<unknown>[] = []
  const films = new FilmPieces(db)
  if (agentMemory.coreDocs) {
    tools.push(createMemoryTool(agentMemory.coreDocs))
  }
  if (options.computers) {
    const cloudComputer = new CloudComputer(machines, hub)
    const hasFiles = options.computers.browserOnly !== true
    if (hasFiles) {
      tools.push(createShellTool(cloudComputer))
      tools.push(...createFileTools(cloudComputer))
    }
    tools.push(createBrowserTool(cloudComputer, hasFiles, (chatId, piece) => films.save(chatId, piece)))
  }
  tools.push(createCountdownTool())
  const runner = new Runner({
    runs,
    events,
    agents,
    queue,
    runtime,
    jobs,
    tools,
    memory: agentMemory,
    compaction: new ChatCompaction(db, runtime),
    contextWindowOf: (userId, provider, model) =>
      models.forUser(userId).getModel(provider, model)?.contextWindow,
  })

  return {
    dataDir,
    db,
    agents,
    memory,
    chats,
    runs,
    events,
    runner,
    queue,
    jobs,
    computers,
    browserCookies,
    films,
    hub,
    machines,
    models,
    logins,
    settings,
  }
}

export { DocumentConflictError, DocumentNotFoundError, InvalidDocumentError } from "@app/memory"
export type { AgentChanges, AgentInfo, NewAgent } from "./agents/service.ts"
export type { RunRecord } from "./chat/run-service.ts"
export { BrowserCookieService } from "./computers/browser-cookies.ts"
export { BOOT_TIMEOUT_MS, type CloudSetup, IDLE_STOP_MS } from "./computers/cloud-machines.ts"
export {
  type AttachedComputer,
  CLOSE_REPLACED,
  type ComputerLink,
  ComputerRequestError,
  type OnlineComputer,
  type RequestOptions,
} from "./computers/hub.ts"
export type { ComputerIdentity, ComputerInfo, DesktopHello } from "./computers/service.ts"
export { ConflictError, InvalidRequestError, NotFoundError } from "./errors.ts"
export type {
  MemoryChange,
  MemoryDocument,
  MemoryDocumentInfo,
  MemoryPlace,
  MemoryVersionText,
} from "./memory/memory-service.ts"
export type { ProviderInfo } from "./models/catalog.ts"
export type { LoginState } from "./models/logins.ts"
export type { ModelInfo, SavedCredential } from "./models/service.ts"
export type { UserSettings } from "./settings/service.ts"
