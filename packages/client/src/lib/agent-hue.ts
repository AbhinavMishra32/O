/**
 * An agent's own colour, always the same for the same id: its cursor, and the ring around its live browser.
 *
 *   agentHue("0193…")   → "#0d9488"
 *
 * Each is dark enough for white words on it, and stands out from most pages.
 */
const HUES = ["#ea580c", "#0d9488", "#7c3aed", "#db2777", "#2563eb", "#16a34a", "#c026d3", "#0284c7"]

export function agentHue(id: string): string {
  let sum = 0
  for (const letter of id) {
    sum = (sum * 31 + letter.charCodeAt(0)) >>> 0
  }
  return HUES[sum % HUES.length] ?? "#ea580c"
}
