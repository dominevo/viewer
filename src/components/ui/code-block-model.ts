/** `CodeBlock`, pure: what text a value becomes. */
export type CodeLanguage = 'json' | 'text'

/** A string is shown as it is; anything else is pretty-printed JSON. A value JSON cannot print is shown as its string form. */
export function codeText(value: unknown): string {
  if (typeof value === 'string') return value
  try {
    const out = JSON.stringify(value, null, 2)
    return out === undefined ? String(value) : out
  } catch {
    return String(value)
  }
}

/** Re-indent a JSON string; text that is not JSON comes back unchanged. */
export function prettyJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}
