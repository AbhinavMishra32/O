/**
 * The HTTP API, assembled from small route files.
 *
 * Every request passes through these steps, top to bottom:
 *
 *   1. CORS          only our own apps may call the API from a browser engine
 *   2. Public        health check, Better Auth (sign up, sign in, sign out), a live picture's "got it"
 *   3. requireUser   from here on, a signed-in user is required
 *   4. User routes   agents, memory, chats, computers, runs, the live stream,
 *                    providers, models, settings, subscription sign-in
 *
 * If a route throws, `handleError` turns it into a JSON error response.
 */
import { Hono } from "hono"
import { cors } from "hono/cors"
import { auth } from "./auth.ts"
import { config } from "./config.ts"
import { handleError } from "./http/errors.ts"
import { requireUser } from "./http/require-user.ts"
import type { AppEnv } from "./http/types.ts"
import { agentRoutes } from "./routes/agents.ts"
import { browserRoutes, browserSeenRoute } from "./routes/browser.ts"
import { agentChatRoutes, chatRoutes } from "./routes/chats.ts"
import { computerRoutes } from "./routes/computers.ts"
import { loginRoutes } from "./routes/logins.ts"
import { memoryRoutes } from "./routes/memory.ts"
import { modelRoutes } from "./routes/models.ts"
import { providerRoutes } from "./routes/providers.ts"
import { runRoutes } from "./routes/runs.ts"
import { settingsRoutes } from "./routes/settings.ts"
import { streamRoutes } from "./routes/stream.ts"

export const app = new Hono<AppEnv>()

// 1. CORS
app.use(
  "/api/*",
  cors({
    origin: config.clientOrigins,
    allowHeaders: ["Content-Type", "Authorization"],
    // The client reads the bearer token from this header after signing in.
    exposeHeaders: ["set-auth-token"],
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    credentials: true,
  }),
)

// 2. Public
app.get("/api/health", (c) => c.json({ ok: true }))
app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw))
// A viewer's random id is its proof here (routes/browser.ts): it's said for every frame.
app.route("/api/browser-seen", browserSeenRoute)

// 3. Everything below needs a signed-in user
app.use("/api/*", requireUser)

// 4. User routes
app.route("/api/agents/:agentId/chats", agentChatRoutes)
app.route("/api/agents", agentRoutes)
app.route("/api/memory", memoryRoutes)
app.route("/api/chats/:chatId/browser", browserRoutes)
app.route("/api/chats", chatRoutes)
app.route("/api/computers", computerRoutes)
app.route("/api/runs", runRoutes)
app.route("/api/stream", streamRoutes)
app.route("/api/providers", providerRoutes)
app.route("/api/models", modelRoutes)
app.route("/api/settings", settingsRoutes)
app.route("/api/logins", loginRoutes)

app.onError(handleError)
