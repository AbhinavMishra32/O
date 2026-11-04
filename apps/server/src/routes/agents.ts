/**
 * The signed-in user's agents.
 *
 *   GET    /api/agents        your agents
 *   POST   /api/agents        create one   { name, description?, instructions?, provider?, model? }
 *   GET    /api/agents/:id    one agent
 *   PATCH  /api/agents/:id    change it    { name?, description?, instructions?, provider?, model? }
 *   DELETE /api/agents/:id    delete it (and its memory)
 *
 * Someone else's agent answers 404, exactly like one that doesn't exist.
 * An agent's memory has its own routes, in memory.ts.
 */
import type { AgentInfo } from "@app/core"
import { Hono } from "hono"
import { z } from "zod"
import { core } from "../core.ts"
import type { AppEnv } from "../http/types.ts"
import { jsonBody } from "../http/validate.ts"

export const agentRoutes = new Hono<AppEnv>()

agentRoutes.get("/", async (c) => {
  const agents = await core.agents.list(c.get("userId"))
  return c.json({ agents: agents.map(agentJson) })
})

// Lengths and allowed characters are checked by core, which gives clearer messages.
const createBody = z.object({
  name: z.string(),
  description: z.string().optional(),
  instructions: z.string().optional(),
  provider: z.string().optional(),
  model: z.string().optional(),
})

agentRoutes.post("/", jsonBody(createBody), async (c) => {
  const input = c.req.valid("json")
  const agent = await core.agents.create(c.get("userId"), input)
  return c.json(agentJson(agent), 201)
})

agentRoutes.get("/:id", async (c) => {
  const agent = await core.agents.get(c.get("userId"), c.req.param("id"))
  return c.json(agentJson(agent))
})

const changeBody = z.object({
  name: z.string().optional(),
  description: z.string().optional(),
  instructions: z.string().optional(),
  provider: z.string().optional(),
  model: z.string().optional(),
})

agentRoutes.patch("/:id", jsonBody(changeBody), async (c) => {
  const changes = c.req.valid("json")
  const agent = await core.agents.update(c.get("userId"), c.req.param("id"), changes)
  return c.json(agentJson(agent))
})

agentRoutes.delete("/:id", async (c) => {
  await core.agents.remove(c.get("userId"), c.req.param("id"))
  return c.body(null, 204)
})

/** Dates are sent as milliseconds since 1970, like everywhere else in the API. */
function agentJson(agent: AgentInfo) {
  return {
    ...agent,
    createdAt: agent.createdAt.getTime(),
    updatedAt: agent.updatedAt.getTime(),
  }
}
