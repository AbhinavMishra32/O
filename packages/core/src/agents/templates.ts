/**
 * The starting text of a new agent's three files.
 *
 * The agent reads all three at the start of every turn (Phase 3), so they're
 * written *to the agent*, in the second person ("You are…"). They're starting
 * points: the user can edit them on the agent page, and from Phase 4 the agent
 * can update USER.md and MEMORY.md itself.
 */
import type { AgentFileName } from "./files.ts"

export interface TemplateInput {
  agentName: string
  job: string
  userName: string
}

export function starterFiles(input: TemplateInput): Record<AgentFileName, string> {
  return {
    "SOUL.md": soulTemplate(input),
    "USER.md": userTemplate(input),
    "MEMORY.md": memoryTemplate(input),
  }
}

/** Who the agent is and how it works. */
function soulTemplate({ agentName, job, userName }: TemplateInput): string {
  let jobText = job.trim()
  if (jobText === "") {
    jobText = `Help ${userName} with whatever they ask.`
  }

  return `# ${agentName}

You are ${agentName}, one of ${userName}'s agents.

## Your job

${jobText}

## How you work

- Be direct. Lead with the answer, then the detail.
- When something is unclear, ask one short question instead of guessing.
- Say what you did and what you didn't. Never claim work you haven't done.
- Keep ${userName}'s information to yourself.

## Your files

- USER.md is what you know about ${userName}. Keep it current.
- MEMORY.md is what you've learned while working. Keep it short and useful.
`
}

/** What the agent knows about its user. Starts nearly empty. */
function userTemplate({ userName }: TemplateInput): string {
  return `# About ${userName}

Nothing yet. Add what's worth remembering about ${userName}: how they like
answers, what they're working on, people and projects they mention.
`
}

/** What the agent learns while working. Starts empty. */
function memoryTemplate({ agentName }: TemplateInput): string {
  return `# ${agentName}'s memory

Nothing yet. Add things worth remembering between conversations: decisions,
facts about ongoing work, mistakes not to repeat.
`
}
