/**
 * The agent's own Linux user, so what the agent runs can't reach what the
 * computer program keeps from it.
 *
 * On a cloud computer the program runs as root and holds the browser, its
 * cookies (the user's sign-ins) and the computer's token. The agent's shell
 * commands and file work run as `agent`, which can't read root's files or
 * memory:
 *
 *   const agent = linuxUser("agent")
 *   spawn("bash", ["-lc", command], { uid: agent.uid, gid: agent.gid, env: agentEnv(agent) })
 *   asUser(agent, () => readFileSync(path))      // reads with the agent's permissions
 *
 * On your Mac (5.8) there's no other user: `runAs` is null and everything
 * runs as you, after your OK.
 *
 * Uses:    node:fs, node:process
 * Used by: handlers/shell.ts, handlers/files.ts, handlers/index.ts
 * Built:   5.6
 */
import { readFileSync } from "node:fs"

export interface LinuxUser {
  name: string
  uid: number
  gid: number
  home: string
}

/** Looks a user up in /etc/passwd. */
export function linuxUser(name: string, passwd = readFileSync("/etc/passwd", "utf8")): LinuxUser {
  for (const line of passwd.split("\n")) {
    // name:password:uid:gid:comment:home:shell
    const fields = line.split(":")
    if (fields[0] === name) {
      return {
        name,
        uid: Number(fields[2]),
        gid: Number(fields[3]),
        home: fields[5] ?? "/",
      }
    }
  }
  throw new Error(`There's no user called ${name} on this computer.`)
}

/**
 * Does `work` with the user's permissions, then goes back to root. `work`
 * must be synchronous: nothing else in the program may run while it's
 * someone else.
 */
export function asUser<T>(user: LinuxUser | null, work: () => T): T {
  if (user === null) {
    return work()
  }

  const ids = processIds()
  // Groups first, while still root; the user last.
  ids.setgroups([user.gid])
  ids.setegid(user.gid)
  ids.seteuid(user.uid)
  try {
    return work()
  } finally {
    ids.seteuid(0)
    ids.setegid(0)
    ids.setgroups([0])
  }
}

/** Node's calls for changing who this process is. They exist on Linux and macOS, not Windows. */
function processIds() {
  const { setgroups, setegid, seteuid } = process
  if (setgroups === undefined || setegid === undefined || seteuid === undefined) {
    throw new Error("Running as another user needs Linux.")
  }
  return { setgroups, setegid, seteuid }
}

/**
 * The environment the agent's commands get: a clean one, so nothing of the
 * program's (like its token) leaks in.
 */
export function agentEnv(user: LinuxUser): Record<string, string> {
  return {
    HOME: user.home,
    USER: user.name,
    LOGNAME: user.name,
    SHELL: "/bin/bash",
    PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
    LANG: "C.UTF-8",
    TERM: "xterm-256color",
  }
}
