/**
 * Text Postgres can keep. It refuses two things SQLite took: NUL characters
 * (a command's output can have them: /proc/<pid>/cmdline, a binary file), and,
 * in jsonb, half of an emoji (left where long output was cut). The first are
 * dropped, the second replaced; everything else stays as it is.
 *
 *   storable("a\u0000b")                → "ab"
 *   storable({ content: "a\u0000b" })   → { content: "ab" }
 *
 * Used by: core (events, waiting messages, a run's error), memory (documents)
 */
export function storable<T>(value: T): T {
  if (typeof value === "string") {
    return value.replaceAll("\u0000", "").toWellFormed() as T
  }
  if (Array.isArray(value)) {
    return value.map(storable) as T
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, storable(item)])) as T
  }
  return value
}
