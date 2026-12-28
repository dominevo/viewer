/**
 * kit-ai-json — plain JSON that travels through a chat without being understood here (planning#1665): what an app
 * hands to the hub (`ext`), and the lines of the hub's answer this build does not know. Pure.
 *
 * A value is REBUILT, never passed on as it came: what is not JSON (a function, a class, a number that is not one, a
 * ring) is refused as a whole. A property that is `undefined` is left out, as JSON does.
 */
import type { AiJsonObject, AiJsonValue } from './kit-ai-types.js'

/** The most an app may send as `ext`, in bytes of its JSON. */
export const AI_CHAT_EXT_BYTES = 64 * 1024

/** Deeper than this is a ring, or nothing an app would send. */
const MAX_DEPTH = 32
/** The most values in one: an object that holds the same one many times over would otherwise never end. */
const MAX_VALUES = 500_000

interface Budget {
  left: number
}

const isPlainObject = (value: object): boolean => {
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === null || proto === Object.prototype
}

/** `undefined`: not JSON. */
function rebuilt(value: unknown, depth: number, budget: Budget): AiJsonValue | undefined {
  budget.left -= 1
  if (budget.left < 0 || depth > MAX_DEPTH) return undefined
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (Array.isArray(value)) {
    const items: AiJsonValue[] = []
    for (const item of value) {
      const made = rebuilt(item, depth + 1, budget)
      if (made === undefined) return undefined
      items.push(made)
    }
    return items
  }
  return typeof value === 'object' ? rebuiltObject(value, depth, budget) : undefined
}

function rebuiltObject(value: object, depth: number, budget: Budget): AiJsonObject | undefined {
  if (!isPlainObject(value)) return undefined
  const entries: (readonly [string, AiJsonValue])[] = []
  for (const [key, item] of Object.entries(value)) {
    if (item === undefined) continue
    const made = rebuilt(item, depth + 1, budget)
    if (made === undefined) return undefined
    entries.push([key, made])
  }
  return Object.fromEntries(entries)
}

/** `null`: not a plain JSON object. */
export function parseAiJsonObject(value: unknown): AiJsonObject | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return rebuiltObject(value, 0, { left: MAX_VALUES }) ?? null
}

/** What an app sends along with a chat. `null`: not a plain JSON object, or larger than one may be. */
export function parseAiChatExt(value: unknown): AiJsonObject | null {
  const ext = parseAiJsonObject(value)
  return ext !== null && new TextEncoder().encode(JSON.stringify(ext)).byteLength <= AI_CHAT_EXT_BYTES ? ext : null
}
