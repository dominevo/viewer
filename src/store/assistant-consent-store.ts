/**
 * assistant-consent-store — where a person's answer to the assistant's consent sheet is kept (planning#1520): the
 * `AiConsentStore` of `plugins/kit-ai-consent.ts` over a `KvStore`.
 *
 * DEVICE level, one copy per hub AND signed-in person, like the assistant's settings next to it: the key ends with
 * `assistantPerson` (`assistant-settings.ts`). What is stored is what the person agreed to (how far, whom, which
 * photo by its id) and which conversations were on the hub, never a text. The value read back is handed over unparsed: the consent model parses it and trusts none of it.
 */
import type { KvStore } from '../connection/server-store.js'
import type { AiConsentStore } from '../plugins/kit-ai-consent.js'

/** The family the answers live in; declared in `storage-levels.ts`. */
export const ASSISTANT_CONSENT_KEY_PREFIX = 'dominevo.v2.assistant-consent.'

function parseJson(raw: string): unknown {
  try {
    const parsed: unknown = JSON.parse(raw)
    return parsed
  } catch {
    return null
  }
}

export function createAssistantConsentStore(kv: KvStore): AiConsentStore {
  const key = (person: string): string => `${ASSISTANT_CONSENT_KEY_PREFIX}${person}`
  return {
    async read(person) {
      const raw = await kv.getItem(key(person))
      return raw === null ? null : parseJson(raw)
    },
    write: async (person, record) => kv.setItem(key(person), JSON.stringify({ version: record.version, granted: [...record.granted] })),
  }
}
