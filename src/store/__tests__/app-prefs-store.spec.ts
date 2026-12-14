/**
 * The order and hidden set of the shell's apps: an ACCOUNT value, cached per hub, validated whatever
 * put it there, and a document equal to the defaults stores nothing.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { APP_PREFS_DEFAULTS } from '../../apps/app-prefs.js'
import { buildAccountSections } from '../../account/account-sections.js'
import { APP_PREFS_STORAGE_KEY, useAppPrefsStore } from '../app-prefs-store.js'
import { scopedStorageKey, useServerScopeStore } from '../server-scope.js'
import { storageLevelOf } from '../storage-levels.js'

const KEY = scopedStorageKey(APP_PREFS_STORAGE_KEY, 'hub-a')
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

beforeEach(async () => {
  await AsyncStorage.clear()
  useServerScopeStore.setState({ serverId: 'hub-a' })
  useAppPrefsStore.setState({ prefs: APP_PREFS_DEFAULTS, hydrated: false, serverId: 'hub-a' })
})

describe('app prefs store', () => {
  it('an install that never edited reads the defaults', async () => {
    await useAppPrefsStore.getState().hydrate()
    expect(useAppPrefsStore.getState().prefs).toEqual(APP_PREFS_DEFAULTS)
    expect(useAppPrefsStore.getState().hydrated).toBe(true)
  })

  it('persists under the hub-scoped key and reads it back', async () => {
    useAppPrefsStore.getState().setPrefs({ order: ['b', 'a'], hidden: ['c'] })
    await tick()
    expect(await AsyncStorage.getItem(KEY)).not.toBeNull()
    useAppPrefsStore.setState({ prefs: APP_PREFS_DEFAULTS, hydrated: false })
    await useAppPrefsStore.getState().hydrate()
    expect(useAppPrefsStore.getState().prefs).toEqual({ order: ['b', 'a'], hidden: ['c'] })
  })

  it('a value equal to the defaults stores nothing, and reset clears the key', async () => {
    useAppPrefsStore.getState().setPrefs({ order: ['a'], hidden: [] })
    await tick()
    useAppPrefsStore.getState().reset()
    await tick()
    expect(await AsyncStorage.getItem(KEY)).toBeNull()
  })

  it('what the account sends is validated before it is adopted', () => {
    useAppPrefsStore.getState().applyAccount({ order: ['a', 7], hidden: 'nope' })
    expect(useAppPrefsStore.getState().prefs).toEqual({ order: ['a'], hidden: [] })
    useAppPrefsStore.getState().applyAccount('garbage')
    expect(useAppPrefsStore.getState().prefs).toEqual(APP_PREFS_DEFAULTS)
  })
})

describe('the appPrefs account section', () => {
  const section = buildAccountSections().find((s) => s.namespace === 'viewer.app' && s.name === 'appPrefs')

  it('is declared in viewer.app and the key is an account level', () => {
    expect(section).toBeDefined()
    expect(storageLevelOf(APP_PREFS_STORAGE_KEY)?.level).toBe('account')
  })

  it('reads, applies and finds another hub\'s cached copy', async () => {
    if (section === undefined) throw new Error('section missing')
    section.apply({ order: ['x'], hidden: ['y'] })
    expect(section.read()).toEqual({ order: ['x'], hidden: ['y'] })
    await AsyncStorage.setItem(scopedStorageKey(APP_PREFS_STORAGE_KEY, 'hub-b'), JSON.stringify({ order: ['z'], hidden: [] }))
    expect(await section.readCached('hub-b')).toEqual({ order: ['z'], hidden: [] })
    expect(await section.readCached('hub-none')).toEqual(APP_PREFS_DEFAULTS)
  })
})
