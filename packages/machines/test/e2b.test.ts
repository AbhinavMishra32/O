/**
 * The E2B provider, with a stand-in for E2B: which calls it makes, that the
 * computer program is started after every create and start, and how it
 * reads E2B's states.
 */
import { describe, expect, it } from "vitest"
import { type E2BApi, E2BProvider, LAUNCH_PROGRAM } from "../src/index.ts"

/** A stand-in E2B: records each call, and knows one sandbox's state. */
function fakeE2B(state: "running" | "paused" | null = "running") {
  const calls: string[] = []
  const api: E2BApi = {
    async create(template, env, name) {
      calls.push(`create ${template} ${name} ${JSON.stringify(env)}`)
      return "sbx-1"
    },
    async connect(id) {
      calls.push(`connect ${id}`)
    },
    async pause(id) {
      calls.push(`pause ${id}`)
    },
    async kill(id) {
      calls.push(`kill ${id}`)
    },
    async state() {
      return state
    },
    async runAsRoot(id, command) {
      calls.push(`root ${id}: ${command}`)
    },
  }
  return { calls, provider: new E2BProvider({ template: "o-computer", apiKey: "test", api }) }
}

describe("the E2B provider", () => {
  it("creates a sandbox from our template with the env, then starts the computer program", async () => {
    const { calls, provider } = fakeE2B()
    const machine = await provider.create({ name: "o-computer-c1", env: { O_COMPUTER_TOKEN: "abc" } })

    expect(machine).toEqual({ id: "sbx-1", state: "starting" })
    expect(calls).toEqual([
      'create o-computer o-computer-c1 {"O_COMPUTER_TOKEN":"abc"}',
      `root sbx-1: ${LAUNCH_PROGRAM}`,
    ])
  })

  it("resumes on start and makes sure the program is running", async () => {
    const { calls, provider } = fakeE2B()
    await provider.start("sbx-1")
    expect(calls).toEqual(["connect sbx-1", `root sbx-1: ${LAUNCH_PROGRAM}`])
  })

  it("pauses to stop, and kills to destroy", async () => {
    const { calls, provider } = fakeE2B()
    await provider.stop("sbx-1")
    await provider.destroy("sbx-1")
    expect(calls).toEqual(["pause sbx-1", "kill sbx-1"])
  })

  it("starts the program only if it isn't running", () => {
    // Only a real `node /opt/o/computer.mjs` counts, not this shell (whose line has the path too).
    expect(LAUNCH_PROGRAM).toMatch(/^pgrep -f '\^node \/opt\/o\/computer\.mjs' >\/dev\/null \|\| /)
  })

  it("reads E2B's states as ours", async () => {
    expect(await fakeE2B("running").provider.info("sbx-1")).toEqual({ id: "sbx-1", state: "running" })
    expect(await fakeE2B("paused").provider.info("sbx-1")).toEqual({ id: "sbx-1", state: "stopped" })
    expect(await fakeE2B(null).provider.info("sbx-1")).toEqual({ id: "sbx-1", state: "gone" })
  })
})
