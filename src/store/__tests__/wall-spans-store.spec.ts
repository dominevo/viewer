/**
 * The tile sizes of the derived walls: an ACCOUNT value, cached per hub,
 * validated whatever put it there, synced as a `viewer.grids` section.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { buildAccountSections } from '../../account/account-sections.js'
import { scopedStorageKey, useServerScopeStore } from '../server-scope.js'
import { storageLevelOf } from '../storage-levels.js'
import { WALL_SPANS_DEFAULTS, WALL_SPANS_STORAGE_KEY, parseWallSpans, useWallSpansStore, withWallSpans } from '../wall-spans-store.js'

const KEY = scopedStorageKey(WALL_SPANS_STORAGE_KEY, 'hub-a')
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

beforeEach(async () => {
  await AsyncStorage.clear()
  useServerScopeStore.setState({ serverId: 'hub-a' })
  useWallSpansStore.setState({ doc: WALL_SPANS_DEFAULTS, hydrated: false, serverId: 'hub-a' })
})

describe('wall spans store', () => {
  it('keeps one wall per key and one map per orientation', () => {
    const a = withWallSpans(WALL_SPANS_DEFAULTS, 'favourites', 'portrait', { '3': { cw: 2, ch: 1 } })
    const b = withWallSpans(a, 'favourites', 'landscape', { '4': { cw: 2, ch: 2 } })
    expect(b).toEqual({ favourites: { portrait: { '3': { cw: 2, ch: 1 } }, landscape: { '4': { cw: 2, ch: 2 } } } })
    expect(withWallSpans(withWallSpans(b, 'favourites', 'portrait', {}), 'favourites', 'landscape', {})).toEqual({})
  })

  it('persists under the hub-scoped key and reads it back', async () => {
    useWallSpansStore.getState().setSpans('zone:1', 'portrait', { '9': { cw: 1, ch: 2 } })
    await tick()
    expect(await AsyncStorage.getItem(KEY)).not.toBeNull()
    useWallSpansStore.setState({ doc: WALL_SPANS_DEFAULTS, hydrated: false })
    await useWallSpansStore.getState().hydrate()
    expect(useWallSpansStore.getState().doc).toEqual({ 'zone:1': { portrait: { '9': { cw: 1, ch: 2 } } } })
  })

  it('clearing the last size clears the key', async () => {
    useWallSpansStore.getState().setSpans('zone:1', 'portrait', { '9': { cw: 1, ch: 2 } })
    useWallSpansStore.getState().setSpans('zone:1', 'portrait', {})
    await tick()
    expect(await AsyncStorage.getItem(KEY)).toBeNull()
  })

  it('validates what the account sends', () => {
    expect(parseWallSpans('x')).toEqual({})
    expect(parseWallSpans({ w: { portrait: { '1': { cw: 7, ch: 1 }, '2': { cw: 2, ch: 2 } } }, v: 5 })).toEqual({
      w: { portrait: { '2': { cw: 2, ch: 2 } } },
    })
  })

  it('is declared account-level and is a viewer.grids section', () => {
    expect(storageLevelOf(KEY)?.level).toBe('account')
    expect(buildAccountSections().some((s) => s.namespace === 'viewer.grids' && s.name === 'wallSpans')).toBe(true)
  })
})
