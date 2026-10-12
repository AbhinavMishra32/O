/**
 * The Docker provider, with a fake `docker` command: the commands it runs,
 * and how it reads what Docker says.
 */
import { describe, expect, it } from "vitest"
import { DockerProvider } from "../src/index.ts"

/** A fake docker: records each command and answers from `replies`. */
function fakeDocker(replies: Record<string, string | Error> = {}) {
  const ran: string[][] = []
  const run = async (args: string[]) => {
    ran.push(args)
    const reply = replies[args[0] ?? ""]
    if (reply instanceof Error) {
      throw reply
    }
    return reply ?? ""
  }
  return { ran, provider: new DockerProvider({ image: "o-computer", run }) }
}

describe("the Docker provider", () => {
  it("creates a container with the env, the two disk volumes and the way back to the server", async () => {
    const { ran, provider } = fakeDocker()
    const machine = await provider.create({ name: "o-computer-c1", env: { O_COMPUTER_TOKEN: "abc" } })

    expect(machine).toEqual({ id: "o-computer-c1", state: "starting" })
    expect(ran[0]).toEqual([
      "run",
      "--detach",
      "--init",
      "--name",
      "o-computer-c1",
      "--label",
      "o.computer=true",
      "--env",
      "O_COMPUTER_TOKEN=abc",
      "--volume",
      "o-computer-c1-home:/home/agent",
      "--volume",
      "o-computer-c1-workspace:/workspace",
      "--add-host",
      "host.docker.internal:host-gateway",
      "o-computer",
    ])
  })

  it("starts and stops by name, keeping the volumes", async () => {
    const { ran, provider } = fakeDocker()
    await provider.stop("o-computer-c1")
    await provider.start("o-computer-c1")

    expect(ran).toEqual([
      ["stop", "o-computer-c1"],
      ["start", "o-computer-c1"],
    ])
  })

  it("reads Docker's status as ours", async () => {
    const cases: [string, string][] = [
      ["running\n", "running"],
      ["exited\n", "stopped"],
      ["created\n", "starting"],
      ["dead\n", "error"],
    ]
    for (const [status, state] of cases) {
      const { provider } = fakeDocker({ inspect: status })
      expect((await provider.info("o-computer-c1")).state).toBe(state)
    }
  })

  it("says a container Docker doesn't have is gone", async () => {
    const { provider } = fakeDocker({ inspect: new Error("Error: No such object: o-computer-c1") })
    expect(await provider.info("o-computer-c1")).toEqual({ id: "o-computer-c1", state: "gone" })
  })

  it("passes other Docker errors on", async () => {
    const { provider } = fakeDocker({ inspect: new Error("Cannot connect to the Docker daemon") })
    await expect(provider.info("o-computer-c1")).rejects.toThrow("Cannot connect to the Docker daemon")
  })

  it("destroys the container and its disk, even if the container is already gone", async () => {
    const { ran, provider } = fakeDocker({ rm: new Error("Error: No such container: o-computer-c1") })
    await provider.destroy("o-computer-c1")

    expect(ran.at(-1)).toEqual(["volume", "rm", "--force", "o-computer-c1-home", "o-computer-c1-workspace"])
  })
})
