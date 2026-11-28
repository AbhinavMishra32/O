/**
 * @app/machines: boots the machines cloud computers run on (swap point #2).
 *
 *   provider.ts   MachineProvider: create, start, stop, destroy, info
 *   e2b.ts        E2B sandboxes: small cloud VMs that pause with their memory (the cloud provider)
 *   docker.ts     containers on this machine (self-hosting, tests)
 *   local.ts      only a browser, as a process on this machine (trying things out)
 *
 * Nothing here knows about
 * agents, users or the computer protocol: a provider only boots machines.
 */
export { type DockerOptions, DockerProvider, type DockerRunner } from "./docker.ts"
export { type E2BApi, type E2BOptions, E2BProvider, LAUNCH_PROGRAM, SESSION_MS } from "./e2b.ts"
export { type LocalOptions, LocalProvider } from "./local.ts"
export type { MachineInfo, MachineProvider, MachineSpec, MachineState } from "./provider.ts"
