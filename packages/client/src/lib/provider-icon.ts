/**
 * Which Opaline icon to show for a provider.
 *
 * Most pi provider ids are also Opaline icon names ("anthropic", "mistral"…).
 * These are the exceptions: if a provider id starts with the prefix, use the icon.
 */
const ICON_BY_PREFIX = [
  { prefix: "github-copilot", icon: "copilot" },
  { prefix: "moonshotai", icon: "moonshot" },
  { prefix: "kimi", icon: "kimi" },
  { prefix: "vercel", icon: "vercel" },
  { prefix: "cloudflare", icon: "cloudflare" },
  { prefix: "opencode", icon: "opencode" },
  { prefix: "zai", icon: "zai" },
  { prefix: "minimax", icon: "minimax" },
  { prefix: "openai", icon: "openai" },
  { prefix: "google", icon: "google" },
]

export function iconFor(providerId: string): string {
  for (const { prefix, icon } of ICON_BY_PREFIX) {
    if (providerId.startsWith(prefix)) {
      return icon
    }
  }
  return providerId
}
