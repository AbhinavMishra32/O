/**
 * An agent using a website, end to end, with a person watching: the message
 * typed in the app, the agent's code run in a real browser on this machine,
 * the shop getting the order, the cursor gliding over the live picture, and
 * the person taking the browser over to sign in.
 *
 * Only the model is scripted (src/server.ts). Needs a browser on this machine
 * (find-browser.ts); skipped without one. E2E_SHOTS=<folder> keeps pictures of
 * what the person saw.
 */
import { join } from "node:path"
import { findBrowser } from "@app/computer"
import type { Page } from "playwright-core"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { type Stack, startStack } from "../src/stack.ts"

const found = findBrowser()
const PASSWORD = "only-the-shop-sees-this"

/** What the page writes down about the cursor, as it moves. */
interface Seen {
  positions: { x: number; y: number }[]
  ripples: number
  labels: string[]
}

describe.skipIf(found === null)("an agent using a website", () => {
  let stack: Stack
  let page: Page
  /** Everything the server sent the person's app. */
  const failures: string[] = []

  beforeAll(async () => {
    stack = await startStack(found?.path ?? "")
    page = await stack.browser.newPage({ viewport: { width: 1440, height: 900 } })
    page.on("pageerror", (error) => failures.push(error.message))

    await page.goto(stack.web)
    await page.getByRole("button", { name: "Create an account" }).click()
    await page.getByLabel("Name").fill("Sam")
    await page.getByLabel("Email").fill("sam@example.com")
    await page.getByLabel("Password").fill("password123")
    await page.getByRole("button", { name: "Create account" }).click()
    // Signed in: the form is gone.
    await page.getByLabel("Email").waitFor({ state: "detached" })
  }, 60_000)

  // A failure says what was on screen and what the server said.
  afterEach(async (context) => {
    if (context.task.result?.state === "fail") {
      await shot("failed")
      console.error(
        (await page.locator("body").innerText()).slice(-1_500),
        `\n--- server ---\n${stack.log()}`,
      )
    }
  })

  afterAll(async () => {
    await stack?.close()
  })

  async function shot(name: string) {
    if (process.env.E2E_SHOTS) {
      await page.screenshot({ path: join(process.env.E2E_SHOTS, `${name}.png`) })
    }
  }

  /** A new agent, its empty chat on screen. */
  async function openNewAgent(name: string) {
    const id = await page.evaluate(async (agentName) => {
      const token = Object.values(localStorage).find((value) => value.length > 20)
      const response = await fetch("/api/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: agentName }),
      })
      if (!response.ok) throw new Error(await response.text())
      return (await response.json()).id as string
    }, name)
    await page.goto(`${stack.web}/#/agents/${id}`)
    await page.getByText(`Ask ${name} anything`).waitFor()
  }

  async function say(text: string) {
    await page.getByRole("textbox").first().fill(text)
    await page.keyboard.press("Enter")
  }

  /** Follows the cursor from now on. */
  async function followCursor() {
    await page.evaluate(() => {
      const seen: Seen = { positions: [], ripples: 0, labels: [] }
      ;(window as unknown as { seen: Seen }).seen = seen
      let ripples = new Set<Element>()
      const look = () => {
        const layer = document.querySelector("[data-agent-cursor]")
        const cursor = layer?.querySelector<HTMLElement>(":scope > div")
        if (cursor) {
          const at = { x: Number.parseFloat(cursor.style.left), y: Number.parseFloat(cursor.style.top) }
          const last = seen.positions.at(-1)
          if (last === undefined || last.x !== at.x || last.y !== at.y) seen.positions.push(at)
          const label = cursor.textContent ?? ""
          if (seen.labels.at(-1) !== label) seen.labels.push(label)
        }
        const now = new Set(document.querySelectorAll(".agent-ripple"))
        for (const ripple of now) if (!ripples.has(ripple)) seen.ripples += 1
        ripples = now
        requestAnimationFrame(look)
      }
      look()
    })
  }

  function seen(): Promise<Seen> {
    return page.evaluate(() => (window as unknown as { seen: Seen }).seen)
  }

  it("does the work, with its cursor gliding to each thing just as it uses it", async () => {
    await openNewAgent("Milo")
    await followCursor()
    await say("Buy the blue mug")

    // Nothing but the chat until you ask for the browser itself.
    const open = page.getByRole("button", { name: "Open Milo's browser" })
    await open.waitFor({ timeout: 12_000 })
    const card = page.getByRole("button", { name: /^Watch Milo's browser/ })
    expect(await card.count()).toBe(0)
    await open.click()
    await card.waitFor()
    await expect.poll(async () => (await seen()).ripples, { timeout: 15_000 }).toBeGreaterThan(0)
    await shot("1-click")
    await expect
      .poll(async () => (await seen()).labels.some((label) => label.includes("Ada Lovelace")), {
        timeout: 15_000,
      })
      .toBe(true)
    await shot("2-typing")

    await page.getByText("Done. The shop says: Order 1 for Ada Lovelace.").waitFor({ timeout: 15_000 })
    expect(stack.shop.orders).toEqual(["Ada Lovelace"])
    await shot("3-done")

    // It glided (many steps, not a jump), and stopped on the button: (540..700, 300..350) of 1280×800.
    const { positions, labels } = await seen()
    expect(positions.length).toBeGreaterThan(15)
    const onButton = positions.some(({ x, y }) => x > 42 && x < 56 && y > 37 && y < 45)
    expect(onButton).toBe(true)
    expect(labels.some((label) => label.includes("Add to basket"))).toBe(true)

    // The picture is the page as it ended up, and stays after the work is done.
    const picture = card.locator("img[src^='data:image/jpeg']")
    expect(await picture.count()).toBe(1)
    await expect.poll(() => card.textContent()).toContain("Thank you")
  }, 90_000)

  it("films all of it in the chat, and plays it back", async () => {
    await openNewAgent("Lena")
    await say("Read the mug guide")
    await page.getByRole("img", { name: /words on|Went to/ }).waitFor({ timeout: 15_000 })
    await page.getByText("Live", { exact: true }).waitFor()
    await page.getByText("Warm it first, and it stays hot").waitFor({ timeout: 25_000 })

    // One film for the whole answer, saved with the chat: there after a reload, to be wound to any moment.
    // It's folded into the websites it was on; played again from there.
    await page.reload()
    await page
      .getByRole("button", { name: /Play from here$/ })
      .first()
      .waitFor()
    await page.getByRole("button", { name: "Replay" }).click()
    const moment = page.getByRole("slider", { name: "Moment" })
    await moment.waitFor()
    expect(await moment.count()).toBe(1)
    const length = Number(await moment.getAttribute("max"))
    expect(length).toBeGreaterThan(10_000)
    const typed = page.getByRole("img", { name: "Typed “Grace Hopper”" })
    for (let at = 0.4; at < 0.9 && !(await typed.isVisible()); at += 0.02) {
      await moment.fill(String(Math.round(length * at)))
      await page.waitForTimeout(60)
    }
    // The page itself, in a frame that can run nothing, with the name in its own field.
    await expect
      .poll(async () => {
        await moment.fill(String(Number(await moment.inputValue()) + 150))
        const frames = page.frames().filter((frame) => frame !== page.mainFrame())
        const fields = await Promise.all(
          frames.map((frame) =>
            frame.locator("input").evaluateAll((all) => all.map((one) => (one as HTMLInputElement).value)),
          ),
        )
        return fields.flat()
      })
      .toContain("Grace Hopper")
    expect(await page.locator("iframe:not([sandbox=allow-same-origin])").count()).toBe(0)
    await shot("film-typed")
    expect(failures).toEqual([])
  }, 60_000)

  it("lets you take the browser over to sign in, and hands it back to the agent", async () => {
    await openNewAgent("Nova")
    await say("Sign in to the shop")
    await page.getByText("Take over the browser and sign in, please.").waitFor({ timeout: 12_000 })

    // It's still there after a reload: the agent is waiting, its page is open.
    await page.reload()
    await page.getByRole("button", { name: "Open Nova's browser" }).click({ timeout: 15_000 })
    await page.getByRole("button", { name: /^Watch Nova's browser/ }).click()
    // The one in the big view: the card behind it has its own.
    await page.getByRole("dialog").getByRole("button", { name: "Take over" }).click()

    const screen = page.getByRole("application")
    await screen.waitFor()
    const box = await screen.boundingBox()
    if (box === null) throw new Error("The page isn't on screen")
    /** Clicks the agent's page at (x, y) of its 1280×800. */
    const clickAt = (x: number, y: number) =>
      page.mouse.click(box.x + (x / 1280) * box.width, box.y + (y / 800) * box.height)

    await clickAt(600, 250)
    await page.keyboard.type("sam")
    await clickAt(600, 322)
    await page.keyboard.type(PASSWORD)
    await shot("4-taken-over")
    await page.keyboard.press("Enter")
    await expect
      .poll(() => stack.shop.signIns, { timeout: 15_000 })
      .toEqual([{ name: "sam", password: PASSWORD }])

    await page.getByRole("button", { name: "Hand back" }).click()
    await page.getByText("Thanks. The shop says: Signed in as sam.").waitFor({ timeout: 15_000 })
    await shot("5-handed-back")

    // The chat, tool calls and all, never held the password.
    expect(await page.content()).not.toContain(PASSWORD)
    expect(failures).toEqual([])
  }, 90_000)
})
