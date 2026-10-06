/**
 * Every shape that crosses a wire between the server and the apps.
 *
 * Only types live here, no code. The server, core and the client all import
 * from this one place, so the two sides can't drift apart. Messages and live
 * events are AG-UI's (@ag-ui/core), the open standard for agent ↔ UI streams.
 *
 *   messages.ts   what's said in a chat (you, the agent's thinking and text)
 *   chats.ts      chats and runs, and the "send a message" request
 *   events.ts     what the server streams to the apps
 */
export * from "./chats.ts"
export * from "./events.ts"
export * from "./messages.ts"
