/**
 * @app/computer: the program that makes a machine a computer O can use.
 *
 *   serve.ts         serveComputer: connect, answer requests
 *   connection.ts    the WebSocket to the server, reconnecting
 *   handler.ts       Handler, HandlerError
 *   handlers/        shell, files, screen
 *
 * The same code runs on a cloud computer (apps/computer) and inside the
 * desktop app on your Mac. It never sees model keys, memory or chats: it only
 * runs what the server asks, and answers.
 */
export { type Handler, type HandlerCall, HandlerError, type Handlers } from "./handler.ts"
export { type ServedComputer, type ServeOptions, serveComputer } from "./serve.ts"
