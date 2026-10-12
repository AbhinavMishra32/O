/**
 * Paths the server sends: absolute, or relative to the computer's home.
 *
 *   resolvePath("/workspace", "site/index.html")   → /workspace/site/index.html
 *   resolvePath("/workspace", "/etc/hosts")        → /etc/hosts
 *
 * There's no fence here on purpose. On a cloud computer the VM is the wall;
 * on your Mac every request waits for your OK first (5.8).
 *
 * Used by: handlers/files.ts, handlers/shell.ts
 * Built:   5.5
 */
import { isAbsolute, resolve } from "node:path"

export function resolvePath(home: string, path: string): string {
  if (isAbsolute(path)) {
    return resolve(path)
  }
  return resolve(home, path)
}
