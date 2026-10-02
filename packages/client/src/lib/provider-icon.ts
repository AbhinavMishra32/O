/** Maps pi provider ids to the marks Opaline's ProviderIcon knows. */
const aliases: [prefix: string, icon: string][] = [
  ["github-copilot", "copilot"],
  ["moonshotai", "moonshot"],
  ["kimi", "kimi"],
  ["vercel", "vercel"],
  ["cloudflare", "cloudflare"],
  ["opencode", "opencode"],
  ["zai", "zai"],
  ["minimax", "minimax"],
  ["openai", "openai"],
  ["google", "google"],
]

export function iconFor(provider: string): string {
  return aliases.find(([prefix]) => provider.startsWith(prefix))?.[1] ?? provider
}
