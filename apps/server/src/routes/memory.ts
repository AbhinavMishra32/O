/**
 * An agent's memory: documents it keeps for itself (e.g. "user.md").
 *
 *   GET    /api/agents/:agentId/memory          the documents: name, size, last change
 *   GET    /api/agents/:agentId/memory/:name    one document with its content
 *   PUT    /api/agents/:agentId/memory/:name    create or replace it   { content }
 *   DELETE /api/agents/:agentId/memory/:name    delete it
 *
 * Only the agent's owner gets anything but 404.
 */
import type { MemoryDocument, MemorySummary } from "@app/core"
import { Hono } from "hono"
import { z } from "zod"
import { core } from "../core.ts"
import type { AppEnv } from "../http/types.ts"
import { jsonBody } from "../http/validate.ts"

export const memoryRoutes = new Hono<AppEnv>()

memoryRoutes.get("/", (c) => {
  const documents = core.memory.list(c.get("userId"), agentIdOf(c.req.param()))
  return c.json({ documents: documents.map(summaryJson) })
})

memoryRoutes.get("/:name", (c) => {
  const document = core.memory.read(c.get("userId"), agentIdOf(c.req.param()), c.req.param("name"))
  return c.json(documentJson(document))
})

const writeBody = z.object({
  content: z.string(),
})

memoryRoutes.put("/:name", jsonBody(writeBody), (c) => {
  const { content } = c.req.valid("json")
  core.memory.write(c.get("userId"), agentIdOf(c.req.param()), c.req.param("name"), content)
  return c.body(null, 204)
})

memoryRoutes.delete("/:name", (c) => {
  core.memory.remove(c.get("userId"), agentIdOf(c.req.param()), c.req.param("name"))
  return c.body(null, 204)
})

/** The :agentId from the mount path in app.ts (/api/agents/:agentId/memory). */
function agentIdOf(params: Record<string, string>): string {
  return params.agentId ?? ""
}

function summaryJson(document: MemorySummary) {
  return { ...document, updatedAt: document.updatedAt.getTime() }
}

function documentJson(document: MemoryDocument) {
  return { ...document, updatedAt: document.updatedAt.getTime() }
}
