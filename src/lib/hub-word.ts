/**
 * hub-word: what the connected hub says that its live connection can do (planning#1368), as the page heard it and as the
 * next page is told. A page opens a view on what the hub said last: `auto` in it means that the hub chooses the quality
 * itself. A hub that has said nothing yet is not one that lacks something: the page asks it by opening there.
 *
 * The words are the hub's own and are kept as they came, so that a page newer than this app may know more of them.
 */
export const HUB_WORD_MESSAGE = 'hubWord'

export interface HubWordMessage {
  readonly type: typeof HUB_WORD_MESSAGE
  readonly features: readonly string[]
}

/** More than any hub has. What is longer is no list of features. */
const MOST_FEATURES = 32
const LONGEST_FEATURE = 64

/** A list of features from the page or from the disk. `null`: it is none. */
export function featuresOf(raw: unknown): readonly string[] | null {
  if (!Array.isArray(raw) || raw.length > MOST_FEATURES) return null
  const words = raw.filter(
    (word): word is string => typeof word === 'string' && word !== '' && word.length <= LONGEST_FEATURE,
  )
  return words.length === raw.length ? words : null
}

/** Validate an already-parsed page message; `null` for anything else. */
export function coerceHubWord(data: unknown): HubWordMessage | null {
  if (typeof data !== 'object' || data === null || Reflect.get(data, 'type') !== HUB_WORD_MESSAGE) return null
  const features = featuresOf(Reflect.get(data, 'features'))
  return features === null ? null : { type: HUB_WORD_MESSAGE, features }
}

/** The same validator for the native host's JSON string form. */
export function parseHubWord(raw: string): HubWordMessage | null {
  if (!raw.includes(`"${HUB_WORD_MESSAGE}"`)) return null
  try {
    return coerceHubWord(JSON.parse(raw))
  } catch {
    return null
  }
}
