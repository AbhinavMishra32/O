/**
 * Chats with an agent, and sending messages.
 *
 *   GET    /api/agents/:agentId/chats    the agent's chats
 *   POST   /api/agents/:agentId/chats    start a new chat
 *   PATCH  /api/chats/:id                rename it        { title }
 *   DELETE /api/chats/:id                delete it
 *   GET    /api/chats/:id/messages       everything said so far
 *   POST   /api/chats/:id/messages       send a message   { text, clientMessageId }
 *                                        → 202 + the queued run; the reply arrives on /api/stream
 *
 * Someone else's agent or chat answers 404.
 *
 * Uses:    core.chats, core.runner
 * Built:   3.2 (sending in 3.5)
 */
import { Hono } from "hono"
import { z } from "zod"
import { core } from "../core.ts"
import type { AppEnv } from "../http/types.ts"
import { jsonBody } from "../http/validate.ts"

/** Mounted at /api/agents/:agentId/chats */
export const agentChatRoutes = new Hono<AppEnv>()

agentChatRoutes.get("/", (c) => {
  const chats = core.chats.list(c.get("userId"), agentIdOf(c.req.param()))
  return c.json({ chats })
})

agentChatRoutes.post("/", (c) => {
  const chat = core.chats.create(c.get("userId"), agentIdOf(c.req.param()))
  return c.json(chat, 201)
})

/** Mounted at /api/chats */
export const chatRoutes = new Hono<AppEnv>()

const renameBody = z.object({
  title: z.string(),
})

chatRoutes.patch("/:id", jsonBody(renameBody), (c) => {
  const { title } = c.req.valid("json")
  const chat = core.chats.rename(c.get("userId"), c.req.param("id"), title)
  return c.json(chat)
})

chatRoutes.delete("/:id", (c) => {
  core.chats.remove(c.get("userId"), c.req.param("id"))
  return c.body(null, 204)
})

chatRoutes.get("/:id/messages", (c) => {
  const messages = core.chats.messages(c.get("userId"), c.req.param("id"))
  return c.json({ messages })
})

const sendBody = z.object({
  text: z.string(),
  clientMessageId: z.string(),
})

chatRoutes.post("/:id/messages", jsonBody(sendBody), (c) => {
  const { text, clientMessageId } = c.req.valid("json")
  const run = core.runner.send(c.get("userId"), c.req.param("id"), text, clientMessageId)
  return c.json(run, 202)
})

/** The :agentId from the mount path in app.ts. */
function agentIdOf(params: Record<string, string>): string {
  return params.agentId ?? ""
}
