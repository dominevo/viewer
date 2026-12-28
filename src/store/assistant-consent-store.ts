/**
 * assistant-consent-store — where a person's answer to the assistant's consent sheet is kept (planning#1520): the
 * `AiConsentStore` of `plugins/kit-ai-consent.ts` over a `KvStore`.
 *
 * DEVICE level, one copy per hub AND signed-in person, like the assistant's settings next to it: the key ends with
 * `assistantPerson` (`assistant-settings.ts`). What is stored is what the person agreed to (how far, whom, which
 * photo by its id) and which conversations were on the hub, by the names their apps gave them; never a text. The value
 * read back is handed over unparsed: the consent model parses it and trusts none of it.
 *
 * A record goes with its person (`forget`): what is held in memory is dropped first, then what is still being written
 * is waited for, then the record is deleted. A read or a write that starts meanwhile waits for that, so no record comes
 * back after its person has gone.
 */
import type { KvStore } from '../connection/server-store.js'
import type { AiConsentStore } from '../plugins/kit-ai-consent.js'

/** The family the answers live in; declared in `storage-levels.ts`. */
export const ASSISTANT_CONSENT_KEY_PREFIX = 'dominevo.v2.assistant-consent.'

export interface AssistantConsentKv extends KvStore {
  getAllKeys(): Promise<readonly string[]>
}

export interface AssistantConsentStore extends AiConsentStore {
  /** Deletes the record of every person `gone` names. Rejects when the storage does. */
  forget(gone: (person: string) => boolean): Promise<void>
}

function parseJson(raw: string): unknown {
  try {
    const parsed: unknown = JSON.parse(raw)
    return parsed
  } catch {
    return null
  }
}

export function createAssistantConsentStore(kv: AssistantConsentKv): AssistantConsentStore {
  const key = (person: string): string => `${ASSISTANT_CONSENT_KEY_PREFIX}${person}`
  let listeners: readonly ((gone: (person: string) => boolean) => void)[] = []
  /** Every write that has not answered. */
  let writing: readonly Promise<void>[] = []
  /** The last deletion; `null` when none is going on. */
  let deleting: Promise<void> | null = null

  const removeAll = async (gone: (person: string) => boolean, before: Promise<void> | null, sent: readonly Promise<void>[]): Promise<void> => {
    await before
    await Promise.all(sent)
    const people = (await kv.getAllKeys()).filter((name) => name.startsWith(ASSISTANT_CONSENT_KEY_PREFIX)).map((name) => name.slice(ASSISTANT_CONSENT_KEY_PREFIX.length))
    for (const person of people) if (gone(person)) await kv.removeItem(key(person))
  }

  return {
    async read(person) {
      if (deleting !== null) await deleting
      const raw = await kv.getItem(key(person))
      return raw === null ? null : parseJson(raw)
    },
    write(person, record) {
      const send = async (): Promise<void> => {
        if (deleting !== null) await deleting
        await kv.setItem(key(person), JSON.stringify({ version: record.version, granted: [...record.granted] }))
      }
      const sent = send()
      const settled = sent.then(
        () => undefined,
        () => undefined,
      )
      writing = [...writing, settled]
      void settled.then(() => {
        writing = writing.filter((other) => other !== settled)
      })
      return sent
    },
    onForgotten(listener) {
      listeners = [...listeners, listener]
    },
    forget(gone) {
      for (const listener of listeners) listener(gone)
      const removal = removeAll(gone, deleting, writing)
      const settled = removal.then(
        () => undefined,
        () => undefined,
      )
      deleting = settled
      void settled.then(() => {
        if (deleting === settled) deleting = null
      })
      return removal
    },
  }
}
