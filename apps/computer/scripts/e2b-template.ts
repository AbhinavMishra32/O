/**
 * Builds our computer template on E2B, from image/Dockerfile, in E2B's
 * cloud: no Docker needed here.
 *
 *   pnpm --filter @app/computer-program template     bundles dist/main.mjs, then this
 *
 * Needs E2B_API_KEY (in the repo's .env). The template is named by
 * COMPUTER_IMAGE, "o-computer" by default; new cloud computers boot from it.
 * Rebuild it whenever the computer program or the Dockerfile changes.
 * Sandboxes made before keep their old program until they're made again.
 *
 * Uses:    the e2b SDK, image/Dockerfile, dist/main.mjs
 * Built:   5.6
 */
import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { defaultBuildLogger, Template } from "e2b"

const appDir = resolve(import.meta.dirname, "..")
const repoRoot = resolve(appDir, "../..")
for (const file of [".env.local", ".env"]) {
  const path = resolve(repoRoot, file)
  if (existsSync(path)) {
    process.loadEnvFile(path)
  }
}

const apiKey = process.env.E2B_API_KEY
if (apiKey === undefined || apiKey === "") {
  console.error("E2B_API_KEY isn't set. Put it in the repo's .env.")
  process.exit(1)
}
const name = process.env.COMPUTER_IMAGE ?? "o-computer"

// The Dockerfile without its CMD: E2B would run that once while building,
// with no server address or token. Our provider (packages/machines/e2b.ts)
// starts the program in each sandbox, with that sandbox's own.
const dockerfile = readFileSync(resolve(appDir, "image/Dockerfile"), "utf8")
const lines: string[] = []
for (const line of dockerfile.split("\n")) {
  if (!line.startsWith("CMD ")) {
    lines.push(line)
  }
}

// The Dockerfile's COPY lines read from this folder (dist/main.mjs).
const template = Template({ fileContextPath: appDir }).fromDockerfile(lines.join("\n"))

console.log(`Building the "${name}" template on E2B…`)
const built = await Template.build(template, name, {
  apiKey,
  // What each cloud computer gets: room for Chromium and an agent's work.
  cpuCount: 2,
  memoryMB: 2048,
  onBuildLogs: defaultBuildLogger(),
})
console.log(`Built "${built.name}". New cloud computers boot from it.`)
