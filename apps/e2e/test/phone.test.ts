/**
 * The app on a phone, end to end: a small touch screen, everything done with
 * taps. Finding your way around, a chat that fills the screen, and taking the
 * agent's browser over to sign in, zoomed in far enough to hit a field.
 *
 * Only the model is scripted (src/server.ts). Needs a browser on this machine;
 * skipped without one. E2E_SHOTS=<folder> keeps pictures of what the person saw.
 */
import { join } from "node:path"
import { findBrowser } from "@app/computer"
import type { Page } from "playwright-core"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { type Stack, startStack } from "../src/stack.ts"

const found = findBrowser()
const PASSWORD = "only-the-shop-sees-this"

describe.skipIf(found === null)("the app on a phone", () => {
  let stack: Stack
  let page: Page
  const failures: string[] = []

  beforeAll(async () => {
    stack = await startStack(found?.path ?? "")
    const phone = await stack.browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true,
    })
    page = await phone.newPage()
    page.on("pageerror", (error) => failures.push(error.message))

    await page.goto(stack.web)
    await page.getByRole("button", { name: "Create an account" }).tap()
    await page.getByLabel("Name").fill("Sam")
    await page.getByLabel("Email").fill("sam@example.com")
    await page.getByLabel("Password").fill("password123")
    await shot("phone-0-sign-in")
    await page.getByRole("button", { name: "Create account" }).tap()
    await page.getByLabel("Email").waitFor({ state: "detached" })
  }, 60_000)

  afterEach(async (context) => {
    if (context.task.result?.state === "fail") {
      await shot("phone-failed")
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

  /** Nothing sticks out sideways: a phone page that scrolls sideways is broken. */
  async function expectToFit() {
    const { page: wide, screen } = await page.evaluate(() => ({
      page: document.documentElement.scrollWidth,
      screen: window.innerWidth,
    }))
    expect(wide).toBeLessThanOrEqual(screen)
  }

  it("gets you around with the tab bar, which leaves a chat the whole screen", async () => {
    const tabs = page.getByRole("navigation", { name: "Main" })
    await tabs.getByRole("link", { name: "Memory" }).tap()
    await page.getByRole("heading", { name: "Memory" }).waitFor()
    await expectToFit()
    await tabs.getByRole("link", { name: "Settings" }).tap()
    await page.getByRole("heading", { name: "Settings" }).waitFor()
    await page.getByText("sam@example.com").waitFor()
    await expectToFit()
    await shot("phone-1-settings")

    await tabs.getByRole("link", { name: "Home" }).tap()
    await page.getByRole("button", { name: "New agent" }).first().tap()
    await page.getByLabel("Name").fill("Nova")
    await shot("phone-2-new-agent")
    await page.getByRole("button", { name: "Create agent" }).tap()

    await page.getByRole("link", { name: /Nova/ }).tap()
    await page.getByText("Ask Nova anything").waitFor()
    expect(await tabs.count()).toBe(0)
    await expectToFit()
    await shot("phone-3-new-chat")
  }, 60_000)

  it("lets you sign in on the agent's browser with taps, zoomed in", async () => {
    await page.getByRole("textbox").first().fill("Sign in to the shop")
    await page.getByRole("button", { name: "Send" }).tap()
    await page.getByText("Take over the browser and sign in, please.").waitFor({ timeout: 12_000 })
    // The chat is named after what you said.
    await page.getByRole("heading", { name: "Sign in to the shop" }).waitFor()

    await page.getByRole("button", { name: "Open Nova's browser" }).tap()
    await page.getByRole("button", { name: "Take over" }).tap()
    await page.getByRole("button", { name: "Zoom in" }).tap()

    const screen = page.getByRole("application")
    /** Taps the agent's page at (x, y) of its 1280×800, swiping there first when it's off the screen. */
    async function tapAt(x: number, y: number) {
      const at = await screen.evaluate(
        (area, point) => {
          const view = area.parentElement as HTMLElement
          const box = area.getBoundingClientRect()
          const left = (point.x / 1280) * box.width
          const top = (point.y / 800) * box.height
          view.scrollTo(left - view.clientWidth / 2, top - view.clientHeight / 2)
          const now = area.getBoundingClientRect()
          return { x: now.left + left, y: now.top + top }
        },
        { x, y },
      )
      await page.touchscreen.tap(at.x, at.y)
    }
    async function type(text: string) {
      await page.getByRole("button", { name: "Keyboard" }).tap()
      await page.keyboard.type(text)
    }

    await tapAt(600, 250)
    await type("sam")
    await tapAt(600, 322)
    await type(PASSWORD)
    await shot("phone-4-taken-over")
    await page.keyboard.press("Enter")
    await expect
      .poll(() => stack.shop.signIns, { timeout: 15_000 })
      .toEqual([{ name: "sam", password: PASSWORD }])

    await page.getByRole("button", { name: "Hand back" }).tap()
    await page.getByText("Thanks. The shop says: Signed in as sam.").waitFor({ timeout: 15_000 })
    await expectToFit()
    await shot("phone-5-handed-back")
  }, 60_000)

  it("finds the agent's other chats in a sheet, and renames and deletes one", async () => {
    await page.getByRole("link", { name: "Start a new chat" }).tap()
    await page.getByText("Ask Nova anything").waitFor()
    await page.getByRole("button", { name: "All chats" }).tap()
    await shot("phone-6-chats")
    await page.getByRole("dialog").getByRole("link", { name: "Sign in to the shop" }).tap()
    await page.getByText("Thanks. The shop says: Signed in as sam.").waitFor()

    await page.getByRole("button", { name: "More" }).tap()
    await page.getByRole("menuitem", { name: "Rename chat" }).tap()
    await page.getByLabel("Chat name").fill("The shop")
    await page.getByRole("button", { name: "Rename" }).tap()
    await page.getByRole("heading", { name: "The shop" }).waitFor()

    await page.getByRole("button", { name: "More" }).tap()
    await page.getByRole("menuitem", { name: "Delete chat" }).tap()
    await page.getByRole("button", { name: "Delete" }).tap()
    await page.getByText("Ask Nova anything").waitFor()
    await page.getByRole("button", { name: "All chats" }).tap()
    await page.getByText("No chats yet").waitFor()
    expect(failures).toEqual([])
  }, 60_000)
})
