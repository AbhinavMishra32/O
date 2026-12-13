/**
 * The way from the chat to the agent's live browser: a film in the thread can open it beside the chat, and knows when
 * it is, so the browser is never shown twice.
 *
 *   <ChatBrowser value={{ beside, open }}>…</ChatBrowser>      ChatPage.tsx; null when there's no page open
 *   const browser = useContext(ChatBrowser)                    BrowserScene.tsx
 */
import { createContext } from "react"

export const ChatBrowser = createContext<{
  /** It's open beside the chat. */
  beside: boolean
  open: () => void
} | null>(null)
