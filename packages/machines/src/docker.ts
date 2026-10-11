/**
 * Machines as Docker containers on this computer: for development, and for
 * anyone running O on their own server.
 *
 * A cloud VM can't reach a server on your laptop's localhost; a container
 * can (host.docker.internal). So this provider comes first, and the cloud
 * one follows once the computer protocol works end to end.
 *
 *   create   docker run -d --name <name> -e … -v <name>-disk:/workspace <image>
 *   stop     docker stop    (the volume keeps /workspace)
 *   start    docker start
 *   destroy  docker rm -f, and the volume
 *
 * Uses:    provider.ts, the docker command
 * Used by: O's core (createCore picks the provider)
 * Built:   5.4
 */
import type { MachineInfo, MachineProvider, MachineSpec } from "./provider.ts"

export class DockerProvider implements MachineProvider {
  readonly kind = "docker"
  /** Our computer image: Linux, a desktop, a browser, and the computer program. */
  private image: string

  constructor(image: string) {
    this.image = image
  }

  async create(_spec: MachineSpec): Promise<MachineInfo> {
    throw new Error(`not built yet: 5.4 (${this.image})`)
  }

  async start(_id: string): Promise<void> {
    throw new Error("not built yet: 5.4")
  }

  async stop(_id: string): Promise<void> {
    throw new Error("not built yet: 5.4")
  }

  async destroy(_id: string): Promise<void> {
    throw new Error("not built yet: 5.4")
  }

  async info(_id: string): Promise<MachineInfo> {
    throw new Error("not built yet: 5.4")
  }
}
