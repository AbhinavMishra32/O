/**
 * The browser on this machine an agent can use, without downloading one.
 *
 *   findBrowser()   → { path: "/Applications/Google Chrome.app/…", name: "Google Chrome" }, or null
 *
 * The first of these that's there:
 *
 *   BROWSER_PATH              one you name
 *   Google Chrome, Chromium   installed on this machine
 *   Playwright's Chromium     in its cache (`npx playwright-core install chromium`), the newest first
 *
 * Only the program is shared: the agent's browser runs apart from yours, with a
 * profile of its own, so it never sees your tabs, history or sign-ins.
 *
 * Uses:    playwright-core (where its cache is)
 * Used by: apps/computer/src/local.ts, the browser tests
 * Built:   5.7
 */
import { existsSync, readdirSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

export interface FoundBrowser {
  path: string
  name: string
}

const INSTALLED: Partial<Record<NodeJS.Platform, FoundBrowser[]>> = {
  darwin: [
    { name: "Google Chrome", path: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" },
    { name: "Chromium", path: "/Applications/Chromium.app/Contents/MacOS/Chromium" },
  ],
  linux: [
    { name: "Google Chrome", path: "/opt/google/chrome/chrome" },
    { name: "Chromium", path: "/usr/bin/chromium" },
  ],
  win32: [{ name: "Google Chrome", path: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" }],
}

/** Where Playwright keeps the browsers it downloads. */
const PLAYWRIGHT_CACHE: Partial<Record<NodeJS.Platform, string>> = {
  darwin: join(homedir(), "Library/Caches/ms-playwright"),
  linux: join(homedir(), ".cache/ms-playwright"),
  win32: join(homedir(), "AppData/Local/ms-playwright"),
}

/** The program inside a Playwright download: chromium-1243/chrome-mac-arm64/… */
const PLAYWRIGHT_PROGRAMS = [
  "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
  "Chromium.app/Contents/MacOS/Chromium",
  "chrome",
  "chrome.exe",
  "chrome-headless-shell",
  "chrome-headless-shell.exe",
]

export function findBrowser(env: NodeJS.ProcessEnv = process.env): FoundBrowser | null {
  if (env.BROWSER_PATH) {
    return existsSync(env.BROWSER_PATH) ? { name: "BROWSER_PATH", path: env.BROWSER_PATH } : null
  }
  for (const browser of INSTALLED[process.platform] ?? []) {
    if (existsSync(browser.path)) {
      return browser
    }
  }
  return playwrightBrowser(env.PLAYWRIGHT_BROWSERS_PATH ?? PLAYWRIGHT_CACHE[process.platform])
}

/** The full Chromium before the headless one, and newer before older. */
function playwrightBrowser(cache: string | undefined): FoundBrowser | null {
  if (cache === undefined || !existsSync(cache)) {
    return null
  }
  const folders = readdirSync(cache)
  for (const kind of [/^chromium-(\d+)$/, /^chromium_headless_shell-(\d+)$/]) {
    const downloads = folders
      .filter((name) => kind.test(name))
      .sort((a, b) => Number(kind.exec(b)?.[1]) - Number(kind.exec(a)?.[1]))
    for (const download of downloads) {
      for (const system of readdirSync(join(cache, download))) {
        for (const program of PLAYWRIGHT_PROGRAMS) {
          const path = join(cache, download, system, program)
          if (existsSync(path)) {
            return { name: "Playwright's Chromium", path }
          }
        }
      }
    }
  }
  return null
}
