/**
 * Chats with an agent, and sending messages.
 *
 *   GET    /api/agents/:agentId/chats    the agent's chats
 *   POST   /api/agents/:agentId/chats    start a new chat
 *   PATCH  /api/chats/:id                rename it        { title }
 *   DELETE /api/chats/:id                delete it
 *   GET    /api/chats/:id/messages       everything said so far
 *   POST   /api/chats/:id/messages       send a message   { text, clientMessageId, delivery? }
 *                                        → 202 { run }: the reply arrives on /api/stream
 *                                        → 202 { queued }: the agent is working; it waits (steer or follow_up)
 *   GET    /api/chats/:id/queue          what's waiting for the agent
 *   PATCH  /api/chats/:id/queue/:message change it, or send it now    { text?, delivery? }
 *   DELETE /api/chats/:id/queue/:message take it back
 *
 * Someone else's agent or chat answers 404.
 *
 * Uses:    core.chats, core.runner, core.queue
 * Built:   3.2 (sending in 3.5) · waiting messages 3.7
 */
import { Hono } from "hono"
import { z } from "zod"
import { core } from "../core.ts"
import type { AppEnv } from "../http/types.ts"
import { jsonBody } from "../http/validate.ts"
import { closeBrowser } from "./browser.ts"

/** Mounted at /api/agents/:agentId/chats */
export const agentChatRoutes = new Hono<AppEnv>()

agentChatRoutes.get("/", async (c) => {
  const chats = await core.chats.list(c.get("userId"), agentIdOf(c.req.param()))
  return c.json({ chats })
})

agentChatRoutes.post("/", async (c) => {
  const chat = await core.chats.create(c.get("userId"), agentIdOf(c.req.param()))
  return c.json(chat, 201)
})

/** Mounted at /api/chats */
export const chatRoutes = new Hono<AppEnv>()

const renameBody = z.object({
  title: z.string(),
})

chatRoutes.patch("/:id", jsonBody(renameBody), async (c) => {
  const { title } = c.req.valid("json")
  const chat = await core.chats.rename(c.get("userId"), c.req.param("id"), title)
  return c.json(chat)
})

chatRoutes.delete("/:id", async (c) => {
  const userId = c.get("userId")
  const chatId = c.req.param("id")
  await core.chats.remove(userId, chatId)
  // Its tabs go too, in the background: the chat is gone either way.
  closeBrowser(userId, chatId).catch((error) =>
    console.error("Couldn't close a deleted chat's browser:", error),
  )
  return c.body(null, 204)
})

chatRoutes.get("/:id/messages", async (c) => {
  const messages = await core.chats.messages(c.get("userId"), c.req.param("id"))
  return c.json({ messages })
})

const sendBody = z.object({
  text: z.string(),
  clientMessageId: z.string().min(1),
  delivery: z.enum(["steer", "follow_up"]).optional(),
})

chatRoutes.post("/:id/messages", jsonBody(sendBody), async (c) => {
  const { text, clientMessageId, delivery } = c.req.valid("json")
  const sent = await core.runner.send(c.get("userId"), c.req.param("id"), text, clientMessageId, delivery)
  return c.json(sent, 202)
})

chatRoutes.get("/:id/queue", async (c) => {
  const queued = await core.queue.ofChat(c.get("userId"), c.req.param("id"))
  return c.json({ queued })
})

const queueBody = z.object({
  text: z.string().optional(),
  delivery: z.enum(["steer", "follow_up"]).optional(),
})

chatRoutes.patch("/:id/queue/:message", jsonBody(queueBody), async (c) => {
  const changes = c.req.valid("json")
  const queued = await core.queue.update(c.get("userId"), c.req.param("id"), c.req.param("message"), changes)
  return c.json(queued)
})

chatRoutes.delete("/:id/queue/:message", async (c) => {
  await core.queue.remove(c.get("userId"), c.req.param("id"), c.req.param("message"))
  return c.body(null, 204)
})

/** The :agentId from the mount path in app.ts. */
function agentIdOf(params: Record<string, string>): string {
  return params.agentId ?? ""
}
