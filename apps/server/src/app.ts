import { Hono } from "hono"
import { cors } from "hono/cors"
import { z } from "zod"
import { auth, hasOwner } from "./auth.ts"
import { core } from "./core.ts"
import { env } from "./env.ts"

type Vars = { Variables: { userId: string } }

export const app = new Hono<Vars>()

app.use(
  "/api/*",
  cors({
    origin: env.clientOrigins,
    allowHeaders: ["Content-Type", "Authorization"],
    exposeHeaders: ["set-auth-token"],
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    credentials: true,
  }),
)

app.get("/api/health", (c) => c.json({ ok: true }))
app.get("/api/setup", (c) => c.json({ hasOwner: hasOwner() }))
app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw))

// Everything below needs a signed-in user.
app.use("/api/*", async (c, next) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers })
  if (!session) return c.json({ error: "Not signed in" }, 401)
  c.set("userId", session.user.id)
  await next()
})

app.get("/api/providers", async (c) => {
  const userId = c.get("userId")
  return c.json({
    providers: core.models.providers(),
    saved: core.models.saved(userId).map((s) => ({ ...s, createdAt: s.createdAt.getTime() })),
  })
})

const keyBody = z.object({ key: z.string().min(1) })

app.put("/api/providers/:provider/key", async (c) => {
  const body = keyBody.safeParse(await c.req.json().catch(() => null))
  if (!body.success) return c.json({ error: "API key is required" }, 400)
  try {
    await core.models.saveApiKey(c.get("userId"), c.req.param("provider"), body.data.key)
  } catch (error) {
    return c.json({ error: (error as Error).message }, 400)
  }
  return c.body(null, 204)
})

app.delete("/api/providers/:provider/key", async (c) => {
  await core.models.remove(c.get("userId"), c.req.param("provider"))
  return c.body(null, 204)
})

app.get("/api/models", async (c) => c.json({ models: await core.models.available(c.get("userId")) }))

app.get("/api/settings", (c) => c.json(core.settings.get(c.get("userId"))))

const defaultModelBody = z.object({ provider: z.string().min(1), model: z.string().min(1) })

app.put("/api/settings/default-model", async (c) => {
  const body = defaultModelBody.safeParse(await c.req.json().catch(() => null))
  if (!body.success) return c.json({ error: "provider and model are required" }, 400)
  core.settings.setDefaultModel(c.get("userId"), body.data.provider, body.data.model)
  return c.body(null, 204)
})

// Subscription sign-in (Claude, ChatGPT, Copilot…). The flow runs here; clients poll it.
const loginBody = z.object({ provider: z.string().min(1) })
const answerBody = z.object({ value: z.string() })

app.post("/api/logins", async (c) => {
  const body = loginBody.safeParse(await c.req.json().catch(() => null))
  if (!body.success) return c.json({ error: "provider is required" }, 400)
  try {
    return c.json(core.logins.start(c.get("userId"), body.data.provider), 201)
  } catch (error) {
    return c.json({ error: (error as Error).message }, 400)
  }
})

app.get("/api/logins/:id", (c) => {
  try {
    return c.json(core.logins.get(c.get("userId"), c.req.param("id")))
  } catch (error) {
    return c.json({ error: (error as Error).message }, 404)
  }
})

app.post("/api/logins/:id/answer", async (c) => {
  const body = answerBody.safeParse(await c.req.json().catch(() => null))
  if (!body.success) return c.json({ error: "value is required" }, 400)
  try {
    core.logins.answer(c.get("userId"), c.req.param("id"), body.data.value)
  } catch (error) {
    return c.json({ error: (error as Error).message }, 400)
  }
  return c.body(null, 204)
})

app.delete("/api/logins/:id", (c) => {
  core.logins.cancel(c.get("userId"), c.req.param("id"))
  return c.body(null, 204)
})
