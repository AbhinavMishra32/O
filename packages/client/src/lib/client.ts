/**
 * The only place the UI talks to the server.
 *
 * - `client.auth` is Better Auth's client: sign up, sign in, sign out, session.
 * - Every other method is one API route.
 *
 * Every request carries the user's bearer token. After signing in, the server
 * sends a new token in the `set-auth-token` header, and we save it.
 */
import { createAuthClient } from "better-auth/react"
import type { ClientConfig, TokenStore } from "../config.tsx"
import type {
  AgentChanges,
  AgentFileName,
  AgentInfo,
  LoginState,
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

  async agentFile(agentId: string, fileName: AgentFileName): Promise<string> {
    const response = await this.send("GET", `${agentPath(agentId)}/files/${fileName}`)
    const body = await response.json()
    return body.content
  }

  async saveAgentFile(agentId: string, fileName: AgentFileName, content: string) {
    await this.send("PUT", `${agentPath(agentId)}/files/${fileName}`, { content })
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
