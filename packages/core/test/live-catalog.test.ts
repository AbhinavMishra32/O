/** The current model lists (models/live-catalog.ts), with pi.dev and models.dev played by a fake fetch. */
import { describe, expect, it } from "vitest"
import { LiveCatalog } from "../src/models/live-catalog.ts"
import { ModelsService } from "../src/models/service.ts"
import { Cipher } from "../src/vault/cipher.ts"
import { UserCredentialStore } from "../src/vault/credential-store.ts"
import { createTestCore, TEST_SECRET_KEY } from "./helpers.ts"

type Site = (url: string, headers: Record<string, string>) => Response

/** A server's models service whose internet is `site`. */
async function setup(site: Site) {
  const { db } = await createTestCore()
  const requests: string[] = []
  const fakeFetch = (async (url: string, init: { headers: Record<string, string> }) => {
    requests.push(url)
    return site(url, init.headers)
  }) as unknown as typeof fetch
  const start = async () => {
    const live = new LiveCatalog(db, fakeFetch)
    await live.restore()
    return new ModelsService(db, new Cipher(TEST_SECRET_KEY), live)
  }
  return { db, start, requests }
}

function model(id: string, name: string) {
  return {
    id,
    name,
    api: "openai-responses",
    baseUrl: "https://api.openai.com/v1",
    reasoning: true,
    contextWindow: 1000,
  }
}

/** Published far in the future: newer than whatever pi ships. */
const PUBLISHED = { "last-modified": "Fri, 01 Jan 2100 00:00:00 GMT", etag: '"v1"' }

const openaiModels = [
  model("gpt-6.1-sol", "GPT-6.1 Sol"),
  model("gpt-9", "GPT-9"),
  model("gpt-9-healthcare", "GPT-9 Healthcare"),
  model("gpt-6.3-astra", "GPT-6.3 Astra"),
]

const online: Site = (url) => {
  if (url.includes("models.dev")) {
    const models = {
      "gpt-6.1-sol": { release_date: "2026-09-29" },
      "gpt-9": { release_date: "2027-01-01" },
      "gpt-9-healthcare": { release_date: "2027-01-01" },
      "gpt-6.3-astra": { release_date: "2026-12-11" },
    }
    return Response.json({ openai: { models } })
  }
  if (url.includes("/openai?")) {
    return Response.json(openaiModels, { headers: PUBLISHED })
  }
  if (url.includes("/openai-codex?")) {
    return Response.json([model("gpt-9", "GPT-9"), model("gpt-6.1-sol", "GPT-6.1 Sol")], {
      headers: PUBLISHED,
    })
  }
  return new Response(null, { status: 404 })
}

const offline: Site = () => {
  throw new Error("offline")
}

const names = async (models: ModelsService) => (await models.available("alice")).map((item) => item.name)

describe("LiveCatalog", () => {
  it("shows models pi doesn't know yet, the newest first, and leaves out the ones that are gone", async () => {
    const { start } = await setup(online)
    const models = await start()
    await models.saveApiKey("alice", "openai", "sk-openai-xyz98765")
    expect(await names(models)).toContain("GPT-4.1")

    await models.live.refresh()

    expect(await names(models)).toEqual(["GPT-9", "GPT-9 Healthcare", "GPT-6.3 Astra", "GPT-6.1 Sol"])
    // It can be called, and so can an old one an agent still has.
    expect(models.forUser("alice").getModel("openai", "gpt-9")).toMatchObject({ provider: "openai" })
    expect(models.forUser("alice").getModel("openai", "gpt-4.1")).toBeDefined()
  })

  it("keeps the chat model when a classifier has the same id", async () => {
    const { start } = await setup((url, headers) => {
      if (url.includes("/openai?")) {
        const chat = { ...model("gpt-9", "GPT-9"), type: "chat" }
        const classifiers = [
          { ...chat, type: "classifier" },
          { ...model("gpt-9-moderation", "GPT-9 Moderation"), type: "classifier" },
        ]
        return Response.json([chat, ...classifiers], { headers: PUBLISHED })
      }
      return online(url, headers)
    })
    const models = await start()
    await models.saveApiKey("alice", "openai", "sk-openai-xyz98765")
    await models.live.refresh()

    expect(await names(models)).toEqual(["GPT-9"])
    expect(models.forUser("alice").getModel("openai", "gpt-9")).toMatchObject({ type: "chat" })
  })

  it("keeps a ChatGPT sign-in to the models ChatGPT runs now", async () => {
    const { db, start } = await setup(online)
    const models = await start()
    const store = new UserCredentialStore(db, new Cipher(TEST_SECRET_KEY), "alice")
    await store.modify("openai", async () => {
      return { type: "oauth", access: "a", refresh: "r", expires: Date.now() + 3_600_000 }
    })

    await models.live.refresh()

    expect(await names(models)).toEqual(["GPT-9", "GPT-6.1 Sol"])
  })

  it("still has them after a restart without internet", async () => {
    let site = online
    const { start } = await setup((url, headers) => site(url, headers))
    const before = await start()
    await before.saveApiKey("alice", "openai", "sk-openai-xyz98765")
    await before.live.refresh()

    site = offline
    const after = await start()
    await after.live.refresh()

    expect((await names(after))[0]).toBe("GPT-9")
  })

  it("asks only for what changed", async () => {
    const seen: (string | undefined)[] = []
    const { start } = await setup((url, headers) => {
      if (url.includes("/openai?")) {
        seen.push(headers["If-None-Match"])
        if (headers["If-None-Match"] === '"v1"') {
          return new Response(null, { status: 304 })
        }
      }
      return online(url, headers)
    })
    const models = await start()
    await models.saveApiKey("alice", "openai", "sk-openai-xyz98765")
    await models.live.refresh()
    await models.live.refresh()

    expect(seen).toEqual([undefined, '"v1"'])
    expect((await names(models))[0]).toBe("GPT-9")
  })

  it("uses pi's own list when that's the newer one", async () => {
    const { start } = await setup((url, headers) => {
      const response = online(url, headers)
      response.headers.set("last-modified", "Thu, 01 Jan 2026 00:00:00 GMT")
      return response
    })
    const models = await start()
    await models.saveApiKey("alice", "openai", "sk-openai-xyz98765")
    await models.live.refresh()

    expect(await names(models)).not.toContain("GPT-9")
    expect(await names(models)).toContain("GPT-4.1")
  })

  it("puts higher versions first when it doesn't know the dates", async () => {
    const { start } = await setup(offline)
    const models = await start()
    await models.saveApiKey("alice", "openai", "sk-openai-xyz98765")
    const list = await names(models)

    expect(list[0]).toBe("GPT-6.3 Astra")
    expect(list.indexOf("GPT-6.2 Sol")).toBeLessThan(list.indexOf("GPT-5.6 Sol"))
  })
})
