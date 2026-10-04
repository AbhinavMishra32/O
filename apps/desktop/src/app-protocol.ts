/**
 * Serves the built UI files at app://desktop/… in the packaged app.
 *
 * Why not just load the files from disk (file://)? A custom protocol gives the
 * page a real, fixed origin, `app://desktop`, which the server's CORS list can
 * allow, and which browser storage treats like a normal website.
 */
import { join, normalize, sep } from "node:path"
import { pathToFileURL } from "node:url"
import { net, protocol } from "electron"

const RENDERER_DIR = join(__dirname, "renderer")

/** Must run before the app is ready. */
export function registerAppProtocol() {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: "app",
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
    },
  ])
}

/** Must run after the app is ready. */
export function serveAppProtocol() {
  protocol.handle("app", (request) => {
    const { pathname } = new URL(request.url)
    const filePath = normalize(join(RENDERER_DIR, decodeURIComponent(pathname)))

    // Refuse anything outside the UI folder, e.g. app://desktop/../../etc/passwd.
    // (Comparing with the trailing separator also rejects sibling folders like "renderer-old".)
    if (!filePath.startsWith(RENDERER_DIR + sep)) {
      return new Response("Not found", { status: 404 })
    }

    return net.fetch(pathToFileURL(filePath).toString())
  })
}
