/**
 * The HTTP API, assembled from small route files.
 *
 * Every request passes through these steps, top to bottom:
 *
 *   1. CORS          only our own apps may call the API from a browser engine
 *   2. Public        health check, and Better Auth (sign up, sign in, sign out)
 *   3. requireUser   from here on, a signed-in user is required
 *   4. User routes   agents and their memory, providers, models, settings, subscription sign-in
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
import { loginRoutes } from "./routes/logins.ts"
import { memoryRoutes } from "./routes/memory.ts"
import { modelRoutes } from "./routes/models.ts"
import { providerRoutes } from "./routes/providers.ts"
import { settingsRoutes } from "./routes/settings.ts"

export const app = new Hono<AppEnv>()

// 1. CORS
app.use(
  "/api/*",
  cors({
    origin: config.clientOrigins,
    allowHeaders: ["Content-Type", "Authorization"],
    // The client reads the bearer token from this header after signing in.
    exposeHeaders: ["set-auth-token"],
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    credentials: true,
  }),
)

// 2. Public
app.get("/api/health", (c) => c.json({ ok: true }))
app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw))

// 3. Everything below needs a signed-in user
app.use("/api/*", requireUser)

// 4. User routes
app.route("/api/agents/:agentId/memory", memoryRoutes)
app.route("/api/agents", agentRoutes)
app.route("/api/providers", providerRoutes)
app.route("/api/models", modelRoutes)
app.route("/api/settings", settingsRoutes)
app.route("/api/logins", loginRoutes)

app.onError(handleError)
