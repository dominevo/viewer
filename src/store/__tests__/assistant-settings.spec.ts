/**
 * The assistant's two choices (planning#1520): on or off, and where it works. One copy per hub and signed-in person,
 * on this install.
 */
import { describe, expect, it } from 'vitest'
import type { KvStore } from '../../connection/server-store.js'
import {
  ASSISTANT_SETTINGS_KEY_PREFIX,
  DEFAULT_ASSISTANT_SETTINGS,
  assistantSettingsKey,
  createAssistantSettingsStore,
  parseAssistantSettings,
} from '../assistant-settings.js'
import { storageLevelOf } from '../storage-levels.js'

function memoryKv(): KvStore & { readonly entries: Map<string, string> } {
  const entries = new Map<string, string>()
  return {
    entries,
    getItem: async (key) => entries.get(key) ?? null,
    setItem: async (key, value) => {
      entries.set(key, value)
    },
    removeItem: async (key) => {
      entries.delete(key)
    },
  }
}

describe('assistant settings', () => {
  it('defaults to on and automatic', () => {
    expect(DEFAULT_ASSISTANT_SETTINGS).toEqual({ enabled: true, engineChoice: 'automatic' })
    expect(parseAssistantSettings(null)).toEqual(DEFAULT_ASSISTANT_SETTINGS)
  })

  it('reads each field on its own: a malformed field is its default, a malformed document is all defaults', () => {
    expect(parseAssistantSettings('{"enabled":false,"engineChoice":"hub"}')).toEqual({ enabled: false, engineChoice: 'hub' })
    expect(parseAssistantSettings('{"enabled":"no","engineChoice":"device"}')).toEqual({ enabled: true, engineChoice: 'device' })
    expect(parseAssistantSettings('{"enabled":false,"engineChoice":"cloud"}')).toEqual({ enabled: false, engineChoice: 'automatic' })
    expect(parseAssistantSettings('not json')).toEqual(DEFAULT_ASSISTANT_SETTINGS)
    expect(parseAssistantSettings('[1]')).toEqual(DEFAULT_ASSISTANT_SETTINGS)
  })

  it('keys by hub and person, and a separator inside an id cannot collide', () => {
    expect(assistantSettingsKey({ serverId: 'hub', userId: 'ann' })).toBe(`${ASSISTANT_SETTINGS_KEY_PREFIX}hub:ann`)
    expect(assistantSettingsKey({ serverId: 'a:b', userId: 'c' })).not.toBe(assistantSettingsKey({ serverId: 'a', userId: 'b:c' }))
  })

  it('is declared a device-level key', () => {
    expect(storageLevelOf(assistantSettingsKey({ serverId: 'hub', userId: 'ann' }))?.level).toBe('device')
  })

  it('two people on one device do not read each other', async () => {
    const kv = memoryKv()
    const ann = createAssistantSettingsStore(kv, { serverId: 'hub', userId: 'ann' })
    const bob = createAssistantSettingsStore(kv, { serverId: 'hub', userId: 'bob' })
    await ann.write({ enabled: false, engineChoice: 'device' })
    expect(await ann.read()).toEqual({ enabled: false, engineChoice: 'device' })
    expect(await bob.read()).toEqual(DEFAULT_ASSISTANT_SETTINGS)
  })

  it('a failed read rejects: it is never taken for the defaults', async () => {
    const kv: KvStore = { ...memoryKv(), getItem: async () => Promise.reject(new Error('storage down')) }
    await expect(createAssistantSettingsStore(kv, { serverId: 'hub', userId: 'ann' }).read()).rejects.toThrow('storage down')
  })
})
