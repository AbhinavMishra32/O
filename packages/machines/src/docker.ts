/**
 * Machines as Docker containers on this computer: for development, and for
 * anyone running O on their own server.
 *
 * A cloud VM can't reach a server on your laptop's localhost; a container
 * can (host.docker.internal). So this provider comes first, and the cloud
 * one follows once everything works end to end.
 *
 *   create   docker run -d --init --name <name> -e … -v <name>-home:/home/agent -v <name>-workspace:/workspace <image>
 *   start    docker start <name>
 *   stop     docker stop <name>              the volumes keep the disk
 *   destroy  docker rm -f <name>, then the two volumes
 *   info     docker inspect <name>           its state, or "gone"
 *
 * The persistent disk is two named volumes: the home folder (browser
 * profile, shell config) and /workspace (your agents' files). The rest of
 * the container comes from the image, so a new image never touches them.
 *
 * Every call runs the `docker` command. Tests hand in their own `run` to see
 * the commands without Docker.
 *
 * Uses:    provider.ts, the docker command
 * Used by: apps/server (config picks the provider), O's core: computers/service.ts
 * Built:   5.4
 */
import { execFile } from "node:child_process"
import type { MachineInfo, MachineProvider, MachineSpec, MachineState } from "./provider.ts"

/** Runs `docker <args>` and resolves with what it printed. Rejects with what it said on failure. */
export type DockerRunner = (args: string[]) => Promise<string>

export interface DockerOptions {
  /** Our computer image, e.g. "o-computer". */
  image: string
  /** How to run docker. Leave it out to run the real command. */
  run?: DockerRunner
}

/** Docker says this when a container doesn't exist. */
const NO_SUCH_CONTAINER = /no such (object|container)/i

export class DockerProvider implements MachineProvider {
  readonly kind = "docker"
  private image: string
  private run: DockerRunner

  constructor(options: DockerOptions) {
    this.image = options.image
    this.run = options.run ?? runDocker
  }

  async create(spec: MachineSpec): Promise<MachineInfo> {
    // --init: a tiny init as process 1, so stray background processes are
    // reaped and `docker stop` ends things promptly.
    const args = ["run", "--detach", "--init", "--name", spec.name, "--label", "o.computer=true"]
    for (const [key, value] of Object.entries(spec.env)) {
      args.push("--env", `${key}=${value}`)
    }
    args.push(
      // The disk that lasts: the home folder and the workspace.
      "--volume",
      `${spec.name}-home:/home/agent`,
      "--volume",
      `${spec.name}-workspace:/workspace`,
      // How the computer reaches the server on this machine.
      "--add-host",
      "host.docker.internal:host-gateway",
      this.image,
    )
    await this.run(args)
    return { id: spec.name, state: "starting" }
  }

  async start(id: string): Promise<void> {
    await this.run(["start", id])
  }

  async stop(id: string): Promise<void> {
    await this.run(["stop", id])
  }

  async destroy(id: string): Promise<void> {
    try {
      await this.run(["rm", "--force", id])
    } catch (error) {
      if (!isNoSuchContainer(error)) {
        throw error
      }
    }
    await this.run(["volume", "rm", "--force", `${id}-home`, `${id}-workspace`])
  }

  async info(id: string): Promise<MachineInfo> {
    let status: string
    try {
      status = await this.run(["inspect", "--format", "{{.State.Status}}", id])
    } catch (error) {
      if (isNoSuchContainer(error)) {
        return { id, state: "gone" }
      }
      throw error
    }
    return { id, state: stateOf(status.trim()) }
  }
}

/** Docker's container status, in our words. */
function stateOf(status: string): MachineState {
  if (status === "running") {
    return "running"
  }
  if (status === "created" || status === "restarting") {
    return "starting"
  }
  if (status === "exited" || status === "paused") {
    return "stopped"
  }
  if (status === "removing") {
    return "stopping"
  }
  return "error"
}

function isNoSuchContainer(error: unknown): boolean {
  return error instanceof Error && NO_SUCH_CONTAINER.test(error.message)
}

/** The real `docker` command. Its error message is what docker printed. */
function runDocker(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("docker", args, (error, stdout, stderr) => {
      if (error) {
        const said = stderr.trim()
        reject(new Error(said === "" ? error.message : said))
        return
      }
      resolve(stdout)
    })
  })
}
