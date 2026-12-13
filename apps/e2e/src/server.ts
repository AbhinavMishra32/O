/**
 * The real server, with a scripted model in place of a paid one: everything
 * else (the API, the database, the runner, the browser) is what you run.
 *
 *   DATA_DIR=… DATABASE_URL=memory: COMPUTER_PROVIDER=local SHOP_URL=http://127.0.0.1:… node src/server.ts
 *
 * The model reads the chat like any other: what it does next depends on the
 * last thing it was told, so its answers prove what really came back.
 *
 *   you: "Buy the blue mug"    opens the shop → clicks Add to basket → types the name, presses Enter → says what the page says
 *   you: "Sign in to the shop" opens the sign-in page → asks you to take over
 *   you, handing it back       reads the page → says who is signed in
 *
 * Uses:    apps/server (core, index), pi-ai (fauxProvider), @app/db
 * Used by: src/stack.ts
 * Built:   5.7
 */
import { schema } from "@app/db"
import {
  type AssistantMessage,
  type Context,
  createModels,
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from "@earendil-works/pi-ai"
import { eq } from "drizzle-orm"
import { core } from "../../server/src/core.ts"

const shop = process.env.SHOP_URL
const PROVIDER = "scripted"
const MODEL = "scripted-1"

const models = createModels()
const faux = fauxProvider({ provider: PROVIDER, models: [{ id: MODEL }], tokensPerSecond: 400 })
models.setProvider(faux.provider)
core.models.forUser = () => models

// Every new agent uses it.
const create = core.agents.create.bind(core.agents)
core.agents.create = async (userId, agent) => {
  const made = await create(userId, agent)
  await core.db
    .update(schema.agent)
    .set({ provider: PROVIDER, model: MODEL })
    .where(eq(schema.agent.id, made.id))
  return made
}

let calls = 0
function browse(title: string, code: string): AssistantMessage {
  calls += 1
  return fauxAssistantMessage(fauxToolCall("browser", { title, code }, { id: `call-${calls}` }), {
    stopReason: "toolUse",
  })
}

function textOf(content: unknown): string {
  if (typeof content === "string") {
    return content
  }
  const parts = content as { text?: string }[]
  return parts.map((part) => part.text ?? "").join("")
}

/** The ref of the thing with this role and name, as the agent reads it in a snapshot. */
function refOf(snapshot: string, thing: string): string {
  const ref = new RegExp(`${thing} \\[ref=(e\\d+)\\]`).exec(snapshot)?.[1]
  return ref ?? "not-on-the-page"
}

function answer(context: Context): AssistantMessage {
  const last = context.messages.findLast((one) => one.role === "user" || one.role === "toolResult")
  const said = textOf(last?.content ?? "")

  if (last?.role === "user") {
    if (said.includes("Buy the blue mug")) {
      return browse("Opening the shop", `await openTab("${shop}/"); console.log((await snapshot(page)).tree)`)
    }
    if (said.includes("Sign in to the shop")) {
      return browse(
        "Opening the sign-in page",
        `await openTab("${shop}/sign-in"); console.log((await snapshot(page)).tree)`,
      )
    }
    if (said.includes("Read the mug guide")) {
      // All of it in one call: every moment of it is shown, however many.
      return browse(
        "Reading up on mugs",
        `const guide = await openTab("${shop}/guide")
await snapshot(guide)
await guide.getByRole("link", { name: "looking after a mug" }).click()
const tab = await openTab("${shop}/")
await tab.getByRole("button", { name: "Add to basket" }).click()
await tab.getByLabel("Your name").fill("Grace Hopper")
await guide.mouse.wheel(0, 900)
await guide.locator("h2").first().innerText()
for (let i = 0; i < 4; i++) await tab.keyboard.press("Tab")
console.log("All read up")`,
      )
    }
    if (said.includes("done in the browser")) {
      return browse("Reading the page", "console.log((await snapshot(page)).tree)")
    }
    return fauxAssistantMessage("Hello.")
  }

  if (said.includes('button "Add to basket"') && !said.includes("In your basket")) {
    const ref = refOf(said, 'button "Add to basket"')
    return browse(
      "Adding the mug",
      `await page.locator("${ref}").click(); console.log((await snapshot(page)).tree)`,
    )
  }
  if (said.includes("In your basket")) {
    const ref = refOf(said, 'textbox "Your name"')
    return browse(
      "Ordering it",
      `await page.locator("${ref}").fill("Ada Lovelace"); await page.locator("${ref}").press("Enter"); console.log((await snapshot(page)).tree)`,
    )
  }
  if (said.includes("All read up")) {
    return fauxAssistantMessage("Warm it first, and it stays hot twice as long.")
  }
  const order = /Order \d+ for [A-Za-z ]+/.exec(said)?.[0]
  if (order !== undefined) {
    return fauxAssistantMessage(`Done. The shop says: ${order}.`)
  }
  const member = /Signed in as [a-z]+/.exec(said)?.[0]
  if (member !== undefined) {
    return fauxAssistantMessage(`Thanks. The shop says: ${member}.`)
  }
  if (said.includes("Password")) {
    return fauxAssistantMessage("The shop wants a password. Take over the browser and sign in, please.")
  }
  return fauxAssistantMessage(`I didn't expect this: ${said.slice(0, 500)}`)
}

/** A quick real model's pace: the time a person has to see what it does. */
const THINK_MS = 900

async function think(context: Context): Promise<AssistantMessage> {
  await new Promise((resolve) => setTimeout(resolve, THINK_MS))
  return answer(context)
}

faux.setResponses(Array.from({ length: 200 }, () => think))
await import("../../server/src/index.ts")
