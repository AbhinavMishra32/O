/**
 * The only place the UI talks to the server.
 *
 * - `client.auth` is Better Auth's client: sign up, sign in, sign out, session.
 * - Every other method is one API route.
 *
 * Every request carries the user's bearer token. After signing in, the server
 * sends a new token in the `set-auth-token` header, and we save it.
 */
import type {
  BrowserInput,
  CancelRunResult,
  ChatInfo,
  Message,
  QueuedDelivery,
  QueuedMessageChanges,
  QueuedMessageInfo,
  RunInfo,
  SendMessageResult,
} from "@app/protocol"
import { createAuthClient } from "better-auth/react"
import type { ClientConfig, TokenStore } from "../config.tsx"
import type {
  AgentChanges,
  AgentInfo,
  LoginState,
  MemoryChange,
  MemoryDocument,
  MemoryDocumentInfo,
  MemoryPlace,
  MemoryVersionText,
  ModelInfo,
  NewAgent,
  ProvidersResponse,
  UserSettings,
} from "./types.ts"

/** An error response from the server, with its message and HTTP status. */
export class ApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export class ApiClient {
  auth: AuthClient
  private serverUrl: string
  private tokens: TokenStore

  constructor(config: ClientConfig) {
    // An empty serverUrl means "same origin" (the web app, where Vite forwards /api to the server).
    if (config.serverUrl === "") {
      this.serverUrl = window.location.origin
    } else {
      this.serverUrl = config.serverUrl
    }
    this.tokens = config.tokens
    this.auth = createBetterAuthClient(this.serverUrl, this.tokens)
  }

  async signOut() {
    try {
      await this.auth.signOut()
    } catch {
      // Even if the server can't be reached, forget the token on this device.
    }
    this.tokens.clear()
  }

  /* ---- Agents ---- */

  async agents(): Promise<AgentInfo[]> {
    const response = await this.send("GET", "/api/agents")
    const body = await response.json()
    return body.agents
  }

  async agent(agentId: string): Promise<AgentInfo> {
    const response = await this.send("GET", agentPath(agentId))
    return response.json()
  }

  async createAgent(input: NewAgent): Promise<AgentInfo> {
    const response = await this.send("POST", "/api/agents", input)
    return response.json()
  }

  async updateAgent(agentId: string, changes: AgentChanges): Promise<AgentInfo> {
    const response = await this.send("PATCH", agentPath(agentId), changes)
    return response.json()
  }

  async deleteAgent(agentId: string) {
    await this.send("DELETE", agentPath(agentId))
  }

  /* ---- Memory ---- */

  async memoryDocuments(): Promise<MemoryDocumentInfo[]> {
    const response = await this.send("GET", "/api/memory")
    const body = await response.json()
    return body.documents
  }

  async memoryDocument(place: MemoryPlace): Promise<MemoryDocument> {
    const response = await this.send("GET", `/api/memory/document?${placeQuery(place)}`)
    return response.json()
  }

  async createMemoryDocument(place: MemoryPlace, content: string) {
    await this.send("POST", "/api/memory/document", { ...place, content })
  }

  /** Refused (409) if the document changed since `version`. */
  async saveMemoryDocument(place: MemoryPlace, content: string, version: number) {
    await this.send("PUT", "/api/memory/document", { ...place, content, version })
  }

  async deleteMemoryDocument(place: MemoryPlace) {
    await this.send("DELETE", `/api/memory/document?${placeQuery(place)}`)
  }

  async memoryHistory(place: MemoryPlace): Promise<MemoryChange[]> {
    const response = await this.send("GET", `/api/memory/history?${placeQuery(place)}`)
    const body = await response.json()
    return body.changes
  }

  async memoryVersion(place: MemoryPlace, version: number): Promise<MemoryVersionText> {
    const response = await this.send("GET", `/api/memory/version?${placeQuery(place)}&version=${version}`)
    return response.json()
  }

  async restoreMemoryDocument(place: MemoryPlace, version: number) {
    await this.send("POST", "/api/memory/restore", { ...place, version })
  }

  async redactMemoryDocument(place: MemoryPlace, text: string) {
    await this.send("POST", "/api/memory/redact", { ...place, text })
  }

  /* ---- Chats ---- */

  async chats(agentId: string): Promise<ChatInfo[]> {
    const response = await this.send("GET", `${agentPath(agentId)}/chats`)
    const body = await response.json()
    return body.chats
  }

  async createChat(agentId: string): Promise<ChatInfo> {
    const response = await this.send("POST", `${agentPath(agentId)}/chats`)
    return response.json()
  }

  async renameChat(chatId: string, title: string): Promise<ChatInfo> {
    const response = await this.send("PATCH", chatPath(chatId), { title })
    return response.json()
  }

  async deleteChat(chatId: string) {
    await this.send("DELETE", chatPath(chatId))
  }

  async chatMessages(chatId: string): Promise<Message[]> {
    const response = await this.send("GET", `${chatPath(chatId)}/messages`)
    const body = await response.json()
    return body.messages
  }

  /** Starts a reply, which arrives on the live stream. While the agent works, the message waits for it. */
  async sendMessage(
    chatId: string,
    text: string,
    clientMessageId: string,
    delivery?: QueuedDelivery,
  ): Promise<SendMessageResult> {
    const body = { text, clientMessageId, delivery }
    const response = await this.send("POST", `${chatPath(chatId)}/messages`, body)
    return response.json()
  }

  /** Your messages the agent hasn't read yet. */
  async queuedMessages(chatId: string): Promise<QueuedMessageInfo[]> {
    const response = await this.send("GET", `${chatPath(chatId)}/queue`)
    const body = await response.json()
    return body.queued
  }

  async changeQueuedMessage(chatId: string, messageId: string, changes: QueuedMessageChanges) {
    await this.send("PATCH", queuedPath(chatId, messageId), changes)
  }

  async takeBackMessage(chatId: string, messageId: string) {
    await this.send("DELETE", queuedPath(chatId, messageId))
  }

  /** Your runs still queued or running, in every chat. */
  async activeRuns(): Promise<RunInfo[]> {
    const response = await this.send("GET", "/api/runs/active")
    const body = await response.json()
    return body.runs
  }

  /** Stop. Messages the agent hadn't read come back. */
  async cancelRun(runId: string): Promise<CancelRunResult> {
    const response = await this.send("POST", `/api/runs/${encodeURIComponent(runId)}/cancel`)
    return response.json()
  }

  /**
   * Opens the live stream (Server-Sent Events). lib/live.ts reads it.
   * Not EventSource: that can't send the bearer token.
   */
  async openStream(lastEventId: string | null, signal: AbortSignal): Promise<Response> {
    const headers: Record<string, string> = {}
    if (lastEventId !== null) {
      headers["Last-Event-ID"] = lastEventId
    }
    return this.openEvents("/api/stream", headers, signal)
  }

  /** A chat's browser, live (5.7): each event is one BrowserViewEvent. 409 when it's off. `viewer`: a random id. */
  async watchBrowser(chatId: string, viewer: string, signal: AbortSignal): Promise<Response> {
    return this.openEvents(`${chatPath(chatId)}/browser?viewer=${viewer}`, {}, signal)
  }

  /** This viewer got that frame: the next may come. */
  async browserSeen(viewer: string, frame: number) {
    await this.send("POST", "/api/browser-seen", { viewer, frame })
  }

  /** A file of a page the agent used, for the chat's film of it. */
  async filmPiece(chatId: string, piece: string): Promise<Blob> {
    const response = await this.send("GET", `${chatPath(chatId)}/browser/film/${piece}`)
    return response.blob()
  }

  async closeBrowserTab(chatId: string, tabId: string) {
    await this.send("DELETE", `${chatPath(chatId)}/browser/tabs/${encodeURIComponent(tabId)}`)
  }

  /** What you did on the chat's browser, having taken it over. */
  async browserInput(chatId: string, events: BrowserInput[]) {
    await this.send("POST", `${chatPath(chatId)}/browser/input`, { events })
  }

  /** You going somewhere on the chat's browser. */
  async browserGo(chatId: string, to: { url: string } | { back: true }) {
    await this.send("POST", `${chatPath(chatId)}/browser/go`, to)
  }

  /** You hand the chat's browser back: its sign-ins are kept. */
  async browserSave(chatId: string) {
    await this.send("POST", `${chatPath(chatId)}/browser/save`)
  }

  /** Opens a Server-Sent Events stream with fetch, which (unlike EventSource) can send the token. */
  private async openEvents(
    path: string,
    extraHeaders: Record<string, string>,
    signal: AbortSignal,
  ): Promise<Response> {
    const headers: Record<string, string> = { ...extraHeaders, Accept: "text/event-stream" }
    const token = this.tokens.get()
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }

    const response = await fetch(this.serverUrl + path, { headers, signal })
    if (!response.ok) {
      const message = await readErrorMessage(response)
      throw new ApiError(message, response.status)
    }
    return response
  }

  /* ---- Providers and models ---- */

  async providers(): Promise<ProvidersResponse> {
    const response = await this.send("GET", "/api/providers")
    return response.json()
  }

  async saveKey(provider: string, key: string) {
    await this.send("PUT", `/api/providers/${encodeURIComponent(provider)}/key`, { key })
  }

  async removeKey(provider: string) {
    await this.send("DELETE", `/api/providers/${encodeURIComponent(provider)}/key`)
  }

  async models(): Promise<ModelInfo[]> {
    const response = await this.send("GET", "/api/models")
    const body = await response.json()
    return body.models
  }

  async settings(): Promise<UserSettings> {
    const response = await this.send("GET", "/api/settings")
    return response.json()
  }

  async setDefaultModel(provider: string, model: string) {
    await this.send("PUT", "/api/settings/default-model", { provider, model })
  }

  async startLogin(provider: string): Promise<LoginState> {
    const response = await this.send("POST", "/api/logins", { provider })
    return response.json()
  }

  async login(loginId: string): Promise<LoginState> {
    const response = await this.send("GET", `/api/logins/${encodeURIComponent(loginId)}`)
    return response.json()
  }

  async answerLogin(loginId: string, value: string) {
    await this.send("POST", `/api/logins/${encodeURIComponent(loginId)}/answer`, { value })
  }

  async cancelLogin(loginId: string) {
    await this.send("DELETE", `/api/logins/${encodeURIComponent(loginId)}`)
  }

  /** Sends one request with the bearer token. Throws an ApiError if the server says no. */
  private async send(method: string, path: string, body?: unknown): Promise<Response> {
    const headers: Record<string, string> = {}

    const token = this.tokens.get()
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }

    let jsonBody: string | undefined
    if (body !== undefined) {
      headers["Content-Type"] = "application/json"
      jsonBody = JSON.stringify(body)
    }

    const response = await fetch(this.serverUrl + path, { method, headers, body: jsonBody })

    if (!response.ok) {
      const message = await readErrorMessage(response)
      throw new ApiError(message, response.status)
    }
    return response
  }
}

function agentPath(agentId: string): string {
  return `/api/agents/${encodeURIComponent(agentId)}`
}

function chatPath(chatId: string): string {
  return `/api/chats/${encodeURIComponent(chatId)}`
}

function queuedPath(chatId: string, messageId: string): string {
  return `${chatPath(chatId)}/queue/${encodeURIComponent(messageId)}`
}

/** ?path=…&agentId=… for a memory document. */
function placeQuery(place: MemoryPlace): string {
  const query = new URLSearchParams({ path: place.path })
  if (place.agentId) {
    query.set("agentId", place.agentId)
  }
  return query.toString()
}

/** Better Auth's client, set up to send our token and save new ones. */
function createBetterAuthClient(serverUrl: string, tokens: TokenStore) {
  return createAuthClient({
    baseURL: serverUrl,
    fetchOptions: {
      auth: {
        type: "Bearer",
        token: () => tokens.get() ?? "",
      },
      onSuccess: (context) => {
        const newToken = context.response.headers.get("set-auth-token")
        if (newToken) {
          tokens.set(newToken)
        }
      },
    },
  })
}

type AuthClient = ReturnType<typeof createBetterAuthClient>

/** The server sends errors as { error: "message" }. */
async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body = await response.json()
    if (typeof body.error === "string") {
      return body.error
    }
  } catch {
    // Not JSON. Fall through to a generic message.
  }
  return `Request failed (${response.status})`
}
