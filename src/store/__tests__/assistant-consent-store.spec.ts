/** The stored consent of the assistant goes with its person (planning#1665). */
import { describe, expect, it } from 'vitest'

import { ASSISTANT_CONSENT_KEY_PREFIX, createAssistantConsentStore, type AssistantConsentKv } from '../assistant-consent-store.js'

const ANN = 'hub-1:ann'
const BOB = 'hub-1:bob'
const RECORD = { version: 2, granted: ['hub-local'] } as const

function memory(): { readonly kv: AssistantConsentKv; readonly keys: () => readonly string[]; hold(): () => void } {
  let values: ReadonlyMap<string, string> = new Map([['another.key', 'x']])
  let gate: Promise<void> = Promise.resolve()
  return {
    keys: () => [...values.keys()],
    hold() {
      let open = (): void => undefined
      gate = new Promise((resolve) => (open = resolve))
      return open
    },
    kv: {
      getItem: async (key) => values.get(key) ?? null,
      async setItem(key, value) {
        await gate
        values = new Map([...values, [key, value]])
      },
      async removeItem(key) {
        values = new Map([...values].filter(([other]) => other !== key))
      },
      getAllKeys: async () => [...values.keys()],
    },
  }
}

describe('the stored consent', () => {
  it('is deleted for whoever is named and for nobody else, and the listeners hear of it first', async () => {
    const { kv, keys } = memory()
    const store = createAssistantConsentStore(kv)
    await store.write(ANN, RECORD)
    await store.write(BOB, RECORD)
    const heard: (readonly boolean[])[] = []
    store.onForgotten((gone) => heard.push([gone(ANN), gone(BOB), keys().length === 3]))
    await store.forget((person) => person === ANN)
    expect(heard).toEqual([[true, false, true]])
    expect(await store.read(ANN)).toBeNull()
    expect(await store.read(BOB)).toEqual(RECORD)
    expect(keys()).toEqual(['another.key', `${ASSISTANT_CONSENT_KEY_PREFIX}${BOB}`])
  })

  it('does not come back with a write that was on its way', async () => {
    const { kv, keys, hold } = memory()
    const store = createAssistantConsentStore(kv)
    const release = hold()
    const written = store.write(ANN, RECORD)
    const forgotten = store.forget((person) => person === ANN)
    const read = store.read(ANN)
    release()
    await Promise.all([written, forgotten])
    expect(await read).toBeNull()
    expect(keys()).toEqual(['another.key'])
  })

  it('takes a yes given after the deletion', async () => {
    const store = createAssistantConsentStore(memory().kv)
    void store.forget(() => true)
    await store.write(ANN, RECORD)
    expect(await store.read(ANN)).toEqual(RECORD)
  })
})
