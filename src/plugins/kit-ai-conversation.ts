/**
 * kit-ai-conversation — the name of a conversation (planning#1665). Pure.
 *
 * The shell keeps what was agreed to under the app AND the name the app gave: two apps with the same name for one share
 * nothing. The hub is told the name alone. Which app it is from never leaves the shell.
 */

/** The longest name an app may give a conversation, and the hub takes. */
const CONVERSATION_CHARS = 200

const isName = (value: unknown): value is string => typeof value === 'string' && value !== '' && value.length <= CONVERSATION_CHARS

/** The conversation under the app that named it. A name that is not one is empty: the runner refuses it. */
export const conversationKey = (appId: string | null, name: unknown): string => (isName(name) ? JSON.stringify([appId, name]) : '')

/** The app's own name again, for the hub. `null`: the key is none of ours, and nothing is said of it. */
export function conversationName(key: string): string | null {
  try {
    const parts: unknown = JSON.parse(key)
    const name: unknown = Array.isArray(parts) && parts.length === 2 ? parts[1] : null
    return isName(name) ? name : null
  } catch {
    return null
  }
}
