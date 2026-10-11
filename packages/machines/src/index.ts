/**
 * @app/machines: boots the machines cloud computers run on (swap point #2).
 *
 *   provider.ts   MachineProvider: create, start, stop, destroy, info
 *   docker.ts     containers on this computer (development, self-hosting)
 *
 * The cloud provider (E2B or Daytona) joins later in 5.4. Nothing here knows about
 * agents, users or the computer protocol: a provider only boots machines.
 */
export { type DockerOptions, DockerProvider, type DockerRunner } from "./docker.ts"
export type { MachineInfo, MachineProvider, MachineSpec, MachineState } from "./provider.ts"
