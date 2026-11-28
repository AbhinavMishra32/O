/**
 * @app/computer: the program that makes a machine a computer O can use.
 *
 *   serve.ts         serveComputer: connect, answer requests
 *   connection.ts    the WebSocket to the server, reconnecting
 *   handler.ts       Handler, HandlerError
 *   browser/         the agent's REPL, its pages and tabs, finding a browser on this machine
 *   handlers/        shell, files, browser; computerHandlers picks them
 *   run-as.ts        the agent's own Linux user, for its commands and files
 *   server-cookies.ts the browser's cookie jar, kept on the server
 *   cookie-jar.ts    what changed in a browser's cookies, to share it
 *
 * The same code runs on a cloud computer (apps/computer) and inside the
 * desktop app on your Mac. It never sees model keys, memory or chats: it only
 * runs what the server asks, and answers.
 */
export { type FoundBrowser, findBrowser } from "./browser/find-browser.ts"
export { DEFAULT_RETRY, type RetryTiming, retryDelay } from "./connection.ts"
export { type Handler, type HandlerCall, HandlerError, type Handlers } from "./handler.ts"
export { type ComputerHandlers, computerHandlers, type HandlerOptions } from "./handlers/index.ts"
export { agentEnv, asUser, type LinuxUser, linuxUser } from "./run-as.ts"
export { type ComputerStatus, type ServedComputer, type ServeOptions, serveComputer } from "./serve.ts"
export { type CookieStore, ServerCookies } from "./server-cookies.ts"
