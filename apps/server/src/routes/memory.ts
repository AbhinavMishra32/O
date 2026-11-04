/**
 * Your memory: the documents your agents keep about you (the Memory page).
 *
 *   GET    /api/memory                                   every document: path, whose, size, deleted
 *   GET    /api/memory/document?path=…&agentId=…         one, with its content and version
 *   POST   /api/memory/document   { path, agentId?, content }            a new one
 *   PUT    /api/memory/document   { path, agentId?, content, version }   your edit; 409 if it changed since `version`
 *   DELETE /api/memory/document?path=…&agentId=…         delete it (its history stays)
 *   GET    /api/memory/history?path=…&agentId=…          every change: who, when, which chat, +/− lines
 *   GET    /api/memory/version?path=…&agentId=…&version=4   that version and the one before
 *   POST   /api/memory/restore    { path, agentId?, version }
 *   POST   /api/memory/redact     { path, agentId?, text }
 *
 * `agentId` says whose an agent's own document is (/memories/agent/…); leave
 * it out for shared ones. Paths have slashes, so they go in the query or the
 * body, not in the URL path.
 */
import type { MemoryChange, MemoryDocument, MemoryDocumentInfo, MemoryPlace } from "@app/core"
import { type Context, Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"
import { core } from "../core.ts"
import type { AppEnv } from "../http/types.ts"
import { jsonBody } from "../http/validate.ts"

export const memoryRoutes = new Hono<AppEnv>()

const place = {
  path: z.string().min(1),
  agentId: z.string().min(1).optional(),
}

memoryRoutes.get("/", async (c) => {
  const documents = await core.memory.list(c.get("userId"))
  return c.json({ documents: documents.map(documentInfoJson) })
})

memoryRoutes.get("/document", async (c) => {
  const document = await core.memory.read(c.get("userId"), placeFromQuery(c))
  return c.json(documentJson(document))
})

memoryRoutes.post("/document", jsonBody(z.object({ ...place, content: z.string() })), async (c) => {
  const { content, ...where } = c.req.valid("json")
  await core.memory.create(c.get("userId"), where, content)
  return c.body(null, 204)
})

memoryRoutes.put(
  "/document",
  jsonBody(z.object({ ...place, content: z.string(), version: z.number().int().positive() })),
  async (c) => {
    const { content, version, ...where } = c.req.valid("json")
    await core.memory.save(c.get("userId"), where, content, version)
    return c.body(null, 204)
  },
)

memoryRoutes.delete("/document", async (c) => {
  await core.memory.remove(c.get("userId"), placeFromQuery(c))
  return c.body(null, 204)
})

memoryRoutes.get("/history", async (c) => {
  const changes = await core.memory.history(c.get("userId"), placeFromQuery(c))
  return c.json({ changes: changes.map(changeJson) })
})

memoryRoutes.get("/version", async (c) => {
  const version = Number(c.req.query("version"))
  if (!Number.isInteger(version) || version < 1) {
    throw new HTTPException(400, { message: "version must be a whole number from 1" })
  }
  return c.json(await core.memory.version(c.get("userId"), placeFromQuery(c), version))
})

memoryRoutes.post(
  "/restore",
  jsonBody(z.object({ ...place, version: z.number().int().positive() })),
  async (c) => {
    const { version, ...where } = c.req.valid("json")
    await core.memory.restore(c.get("userId"), where, version)
    return c.body(null, 204)
  },
)

memoryRoutes.post("/redact", jsonBody(z.object({ ...place, text: z.string().min(1) })), async (c) => {
  const { text, ...where } = c.req.valid("json")
  await core.memory.redact(c.get("userId"), where, text)
  return c.body(null, 204)
})

/** ?path=…&agentId=… */
function placeFromQuery(c: Context<AppEnv>): MemoryPlace {
  const path = c.req.query("path")
  if (!path) {
    throw new HTTPException(400, { message: "path is required" })
  }
  const agentId = c.req.query("agentId")
  if (agentId) {
    return { path, agentId }
  }
  return { path }
}

function documentInfoJson(document: MemoryDocumentInfo) {
  return { ...document, updatedAt: document.updatedAt.getTime() }
}

function documentJson(document: MemoryDocument) {
  return { ...document, updatedAt: document.updatedAt.getTime() }
}

function changeJson(change: MemoryChange) {
  return { ...change, createdAt: change.createdAt.getTime() }
}
