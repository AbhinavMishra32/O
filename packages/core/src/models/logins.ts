/**
 * Subscription sign-in: lets a user connect ChatGPT, Claude or GitHub Copilot
 * by logging in with that provider (OAuth), instead of pasting an API key.
 *
 * pi already knows how to run each provider's sign-in. But pi's sign-in was made
 * for a terminal: it calls us back with "show this link", "show this code" or
 * "ask the user to paste something, and give me the answer".
 *
 * Our app is a different program, maybe on a different machine, so it can't
 * see a terminal. Instead, this service runs the sign-in on the server and
 * keeps a small `LoginState` object up to date. The app asks for that state
 * every second and shows whatever it says.
 *
 *   start()   begin a sign-in, returns its id
 *   get()     the current state (what the app polls)
 *   answer()  send what the user typed into the app
 *   cancel()  stop it
 */
import { randomUUID } from "node:crypto"
import type { AuthEvent, AuthInteraction, AuthPrompt, MutableModels } from "@earendil-works/pi-ai"
import { InvalidRequestError, NotFoundError } from "../errors.ts"
import type { ModelsService } from "./service.ts"

/** What the app needs to show for a sign-in in progress. */
export interface LoginState {
  id: string
  provider: string
  status: "starting" | "waiting" | "prompt" | "connected" | "error"
  message: string
  /** A page the user should open: the sign-in page, or where to type a device code. */
  url?: string
  /** A code the user types on `url` (GitHub Copilot). */
  code?: string
  /** Set when the user should type something into the app. */
  prompt?: {
    message: string
    placeholder?: string
    /** Whether an empty answer is allowed (Copilot: empty = github.com). */
    allowEmpty: boolean
  }
}

/** Everything about one sign-in, including what the app doesn't see. */
interface LoginFlow {
  id: string
  userId: string
  provider: string
  providerName: string
  state: LoginState
  /** Aborting this stops pi's sign-in. */
  abortController: AbortController
  /** Set while pi is waiting for the user to type something. */
  pendingAnswer?: PendingAnswer
  /** When this flow gets thrown away. */
  expiresAt: number
}

/** The two ends of a promise pi is waiting on: call one to give pi its answer. */
interface PendingAnswer {
  resolve: (value: string) => void
  reject: (error: Error) => void
}

/** A sign-in nobody finished is thrown away after this long. */
const ABANDONED_AFTER_MS = 15 * 60 * 1000

/** A finished sign-in stays readable this long, so the app can see "connected" or the error. */
const KEEP_FINISHED_FOR_MS = 60 * 1000

export class LoginService {
  private models: ModelsService
  private deviceId: string
  private flows = new Map<string, LoginFlow>()

  /**
   * @param deviceId a stable ID for this server install; ChatGPT sign-in sends it to OpenAI.
   */
  constructor(models: ModelsService, deviceId: string) {
    this.models = models
    this.deviceId = deviceId
  }

  start(userId: string, provider: string): LoginState {
    this.forgetExpiredFlows()

    const piModels = this.models.forUser(userId)
    const oauth = piModels.getProvider(provider)?.auth.oauth
    if (!oauth) {
      throw new InvalidRequestError("Subscription sign-in is not available for this provider")
    }

    // Only one sign-in per provider at a time.
    this.cancelFlowsFor(userId, provider)

    const id = randomUUID()
    const flow: LoginFlow = {
      id,
      userId,
      provider,
      providerName: oauth.name,
      state: { id, provider, status: "starting", message: `Starting ${oauth.name} sign-in…` },
      abortController: new AbortController(),
      expiresAt: Date.now() + ABANDONED_AFTER_MS,
    }
    this.flows.set(id, flow)

    // Runs in the background. Meanwhile the app polls get() to follow along.
    void this.runSignIn(flow, piModels)

    return flow.state
  }

  get(userId: string, flowId: string): LoginState {
    const flow = this.findOwnFlow(userId, flowId)
    return flow.state
  }

  /** The user typed something into the app (a pasted URL, a code, an Enterprise domain). */
  answer(userId: string, flowId: string, value: string) {
    const flow = this.findOwnFlow(userId, flowId)

    const pendingAnswer = flow.pendingAnswer
    if (!pendingAnswer) {
      throw new InvalidRequestError("This sign-in is not waiting for input")
    }
    flow.pendingAnswer = undefined

    this.setState(flow, {
      status: "waiting",
      message: "Finishing sign-in…",
      url: flow.state.url,
      code: flow.state.code,
    })

    // Hand the answer to pi, which carries on from where it was waiting.
    pendingAnswer.resolve(value.trim())
  }

  cancel(userId: string, flowId: string) {
    const flow = this.flows.get(flowId)
    if (!flow || flow.userId !== userId) {
      return
    }

    flow.abortController.abort()
    if (flow.pendingAnswer) {
      flow.pendingAnswer.reject(new Error("Sign-in cancelled"))
    }
    this.flows.delete(flowId)
  }

  /** Runs pi's sign-in from start to finish, updating the flow's state along the way. */
  private async runSignIn(flow: LoginFlow, piModels: MutableModels) {
    const interaction: AuthInteraction = {
      signal: flow.abortController.signal,
      notify: (event) => this.handleEvent(flow, event),
      prompt: (prompt) => this.handlePrompt(flow, prompt),
    }
    const options = { getDeviceId: () => this.deviceId }

    try {
      // pi saves the tokens through the user's credential store when this succeeds.
      await piModels.login(flow.provider, "oauth", interaction, options)

      if (!flow.abortController.signal.aborted) {
        this.setState(flow, { status: "connected", message: `${flow.providerName} connected` })
      }
    } catch (error) {
      // A cancelled sign-in fails too, but nobody is watching it any more.
      if (!flow.abortController.signal.aborted) {
        this.setState(flow, { status: "error", message: friendlyErrorMessage(error) })
      }
    }

    flow.expiresAt = Date.now() + KEEP_FINISHED_FOR_MS
  }

  /** pi telling us something to show: a link, a device code, or progress text. */
  private handleEvent(flow: LoginFlow, event: AuthEvent) {
    if (event.type === "auth_url") {
      this.setState(flow, {
        status: "waiting",
        message: event.instructions ?? "Finish signing in in your browser.",
        url: event.url,
      })
      return
    }

    if (event.type === "device_code") {
      this.setState(flow, {
        status: "waiting",
        message: "Enter this code in your browser to finish signing in.",
        url: event.verificationUri,
        code: event.userCode,
      })
      return
    }

    // "info" or "progress": change the text, keep showing any link, code or text box.
    flow.state = { ...flow.state, message: event.message }
  }

  /**
   * pi asking a question. We show a text box in the app and return a promise
   * that resolves when the user answers (see answer()).
   */
  private handlePrompt(flow: LoginFlow, prompt: AuthPrompt): Promise<string> {
    // pi's only multiple-choice question is "sign in with the browser, or paste a code?".
    // Browser sign-in still offers a paste box as a backup, so always pick the first option: browser.
    if (prompt.type === "select") {
      const browserOption = prompt.options[0]
      return Promise.resolve(browserOption ? browserOption.id : "")
    }

    this.setState(flow, {
      status: "prompt",
      message: flow.state.message,
      url: flow.state.url,
      code: flow.state.code,
      prompt: {
        message: prompt.message,
        placeholder: prompt.placeholder,
        allowEmpty: prompt.type === "text",
      },
    })

    return new Promise<string>((resolve, reject) => {
      const pendingAnswer: PendingAnswer = { resolve, reject }
      flow.pendingAnswer = pendingAnswer

      // Claude and ChatGPT show the paste box and, at the same time, wait for the
      // browser to redirect back. If the redirect arrives first, pi cancels the
      // question: hide the box and let pi finish on its own.
      prompt.signal?.addEventListener("abort", () => {
        const stillWaitingForThisAnswer = flow.pendingAnswer === pendingAnswer
        if (!stillWaitingForThisAnswer) {
          return
        }

        flow.pendingAnswer = undefined
        this.setState(flow, { status: "waiting", message: "Finishing sign-in…" })
        reject(new Error("Sign-in completed in the browser"))
      })
    })
  }

  /** Replace the state the app sees, keeping the flow's id and provider. */
  private setState(flow: LoginFlow, state: Omit<LoginState, "id" | "provider">) {
    flow.state = { id: flow.id, provider: flow.provider, ...state }
  }

  /** The flow, if it exists and belongs to this user. Otherwise "not found", so ids reveal nothing. */
  private findOwnFlow(userId: string, flowId: string): LoginFlow {
    const flow = this.flows.get(flowId)
    if (!flow || flow.userId !== userId) {
      throw new NotFoundError("Sign-in not found")
    }
    return flow
  }

  private cancelFlowsFor(userId: string, provider: string) {
    for (const flow of this.flows.values()) {
      if (flow.userId === userId && flow.provider === provider) {
        this.cancel(userId, flow.id)
      }
    }
  }

  private forgetExpiredFlows() {
    const now = Date.now()
    for (const flow of this.flows.values()) {
      if (flow.expiresAt < now) {
        this.cancel(flow.userId, flow.id)
      }
    }
  }
}

/**
 * A short message the user can understand. Providers' token errors often
 * include request URLs and response bodies, which shouldn't be shown.
 */
function friendlyErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)

  if (message.includes("invalid_grant")) {
    return "That code was wrong or has expired. Try again."
  }

  // Keep only the first line, and only the part before any " url=…".
  const firstLine = message.split("\n")[0] ?? ""
  const summary = (firstLine.split(" url=")[0] ?? "").trim()
  if (summary === "") {
    return "Sign-in failed"
  }
  return summary.slice(0, 200)
}
