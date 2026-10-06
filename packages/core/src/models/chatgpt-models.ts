/**
 * Makes pi's OpenAI provider list only the models a ChatGPT subscription can run.
 *
 * pi's `openai` provider has two ways to sign in: an API key, or "Sign in with
 * ChatGPT". With an API key every OpenAI model works. With a ChatGPT sign-in,
 * OpenAI only allows the models it offers through Codex, and the rest fail
 * with "model is not supported when using Codex with a ChatGPT account".
 *
 * pi lets a provider say which models a credential can use (`filterModels`),
 * and `getAvailable()` applies it. The `openai` provider doesn't set one, so we
 * add it here. The list of allowed models also comes from pi: its
 * `openai-codex` provider holds exactly the models the ChatGPT backend serves.
 */
import type { Api, Credential, Model, Provider } from "@earendil-works/pi-ai"
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai"
import { openaiCodexProvider } from "@earendil-works/pi-ai/providers/openai-codex"

/** pi's `openai` provider, but a ChatGPT sign-in only sees the models it can run. */
export function openaiProviderWithChatGPTModels(): Provider {
  const openai = openaiProvider()
  const chatgptModelIds = new Set<string>()
  for (const model of openaiCodexProvider().getModels()) {
    chatgptModelIds.add(model.id)
  }

  function filterModels(models: readonly Model<Api>[], credential: Credential | undefined) {
    // An API key (or no credential yet) can use every OpenAI model.
    if (credential?.type !== "oauth") {
      return models
    }

    const allowed: Model<Api>[] = []
    for (const model of models) {
      if (chatgptModelIds.has(model.id)) {
        allowed.push(model)
      }
    }
    return allowed
  }

  return { ...openai, filterModels }
}
