/**
 * The agent's own Linux user: found in /etc/passwd, and given a clean
 * environment, so the program's token never reaches its commands. (Switching
 * to it needs root: that's tried for real in our image.)
 */
import { describe, expect, it } from "vitest"
import { agentEnv, asUser, linuxUser } from "../src/run-as.ts"

const PASSWD = [
  "root:x:0:0:root:/root:/bin/bash",
  "node:x:1000:1000::/home/node:/bin/bash",
  "agent:x:1001:1001::/home/agent:/bin/bash",
].join("\n")

describe("the agent's user", () => {
  it("is looked up by name", () => {
    expect(linuxUser("agent", PASSWD)).toEqual({ name: "agent", uid: 1001, gid: 1001, home: "/home/agent" })
    expect(() => linuxUser("nobody-here", PASSWD)).toThrow("There's no user called nobody-here")
  })

  it("gets a clean environment, without the program's token", () => {
    process.env.O_COMPUTER_TOKEN = "secret"
    const env = agentEnv(linuxUser("agent", PASSWD))
    delete process.env.O_COMPUTER_TOKEN

    expect(env.HOME).toBe("/home/agent")
    expect(env.USER).toBe("agent")
    expect(Object.values(env)).not.toContain("secret")
  })

  it("runs as this program when there's no other user (your Mac)", () => {
    expect(asUser(null, () => 42)).toBe(42)
  })
})
