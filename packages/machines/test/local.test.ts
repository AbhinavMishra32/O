/** The local provider, with small stand-in programs: started, told apart from gone, ended, and given no secrets. */
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { LocalProvider } from "../src/index.ts"

function program(code: string): LocalProvider {
  const path = join(mkdtempSync(join(tmpdir(), "local-")), "program.mjs")
  writeFileSync(path, code)
  return new LocalProvider({ program: path })
}

const spec = { name: "o-computer-1", env: { O_SERVER_URL: "ws://127.0.0.1:1", O_COMPUTER_TOKEN: "t" } }

describe("the local provider", () => {
  it("starts the program, and says it's gone once it's stopped", async () => {
    const provider = program("process.send({ ready: true }); setInterval(() => {}, 1000)")
    const machine = await provider.create(spec)
    expect(machine.state).toBe("running")
    await provider.stop(machine.id)
    await expect.poll(async () => (await provider.info(machine.id)).state).toBe("gone")
    // From before this server started.
    expect((await provider.info("o-computer-1:12345")).state).toBe("gone")
  })

  it("says why it couldn't start", async () => {
    const provider = program(
      'process.send({ ready: false, message: "No browser here." }, () => process.exit(1))',
    )
    await expect(provider.create(spec)).rejects.toThrow("No browser here.")
    await expect(program("process.exit(1)").create(spec)).rejects.toThrow("didn't start")
  })

  it("doesn't hand on the server's keys", async () => {
    process.env.SECRET_KEY = "very-secret"
    const provider = program(
      `const secret = process.env.SECRET_KEY !== undefined
       process.send(secret ? { ready: false, message: "leaked" } : { ready: process.env.O_COMPUTER_TOKEN === "t" })
       setInterval(() => {}, 1000)`,
    )
    const machine = await provider.create(spec)
    expect(machine.state).toBe("running")
    await provider.destroy(machine.id)
    delete process.env.SECRET_KEY
  })
})
