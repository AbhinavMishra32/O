/**
 * MachineProvider: swap point #2. Boots and stops the machines cloud
 * computers run on, and nothing else.
 *
 *   const machine = await provider.create({ name: "o-user-42", env: { O_SERVER_URL, O_COMPUTER_TOKEN } })
 *   await provider.stop(machine.id)     // idle: stopped, its disk kept, nothing to pay for compute
 *   await provider.start(machine.id)    // the next tool call: started again, files where they were
 *
 * A machine boots our image, which starts the computer program; that dials
 * the server with the token from `env` and says hello. From then on the
 * server only talks to it through the hub (the computer protocol), so
 * commands, files and the browser work the same on every provider. Adding a
 * provider is these five methods.
 *
 * A machine (what a provider boots) becomes a computer (what the server
 * talks to) once its program says hello.
 *
 * Uses:    nothing
 * Used by: docker.ts (and the cloud provider), O's core: computers/service.ts
 * Built:   5.4
 */

export interface MachineSpec {
  /** A name that's unique per user, for finding it in the provider's dashboard. */
  name: string
  /** Handed to the computer program: where the server is, and the computer's token. */
  env: Record<string, string>
}

/**
 * Where a machine is in its life, as the provider sees it. "gone": the
 * provider has no such machine (someone deleted it outside O); a new one is
 * made in its place.
 */
export type MachineState = "starting" | "running" | "stopping" | "stopped" | "error" | "gone"

export interface MachineInfo {
  /** The provider's id for it. */
  id: string
  state: MachineState
}

export interface MachineProvider {
  /** "docker", "e2b", "daytona" */
  kind: string
  /**
   * Boots a user's machine for the first time, from our image, with its
   * persistent disk (empty, the first time). Called once per user; from
   * then on it's only ever started and stopped.
   */
  create(spec: MachineSpec): Promise<MachineInfo>
  /** Starts a stopped machine. Its disk is exactly as it was. */
  start(id: string): Promise<void>
  /** Stops it. The disk stays. */
  stop(id: string): Promise<void>
  /** Gone for good, disk and all (the user deletes their computer or their account). */
  destroy(id: string): Promise<void>
  info(id: string): Promise<MachineInfo>
}
