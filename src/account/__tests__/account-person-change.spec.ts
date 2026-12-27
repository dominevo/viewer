/**
 * @vitest-environment jsdom
 *
 * Nothing of one person is written into the account of the next one on the same
 * hub (planning#1558), with the REAL sync engine and the real stores. The next
 * account has no row yet, so the engine seeds it from this device: whatever the
 * previous person left would become his.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { useAppPrefsStore } from '../../store/app-prefs-store.js'
import { useCameraPrefsStore } from '../../store/camera-prefs-store.js'
import { useEventsFilterStore } from '../../store/events-filter-store.js'
import { useGridStore } from '../../store/grid-store.js'
import { useLanguageStore } from '../../store/language-store.js'
import { useOverlayConfigStore } from '../../store/overlay-config-store.js'
import { useReelFilterStore } from '../../store/reel-filter-store.js'
import { useReelHighlightStore } from '../../store/reel-highlight-store.js'
import { scopedStorageKey, useServerScopeStore } from '../../store/server-scope.js'
import { useSettingsStore } from '../../store/settings-store.js'
import { STORAGE_KEY_LEVELS } from '../../store/storage-levels.js'
import { useSystemWidgetsStore } from '../../store/system-widgets-store.js'
import { useWallSpansStore } from '../../store/wall-spans-store.js'
import { useWidgetDesignsStore } from '../../store/widget-designs-store.js'
import { buildAccountSections } from '../account-sections.js'
import type { AccountDocument, AccountNamespace } from '../account-settings-port.js'
import { createAccountSettingsSync } from '../account-settings-sync.js'
import { forgetAccountCopies } from '../forget-account-copies.js'
import { createMemoryAccountPort, type MemoryAccountPort } from '../memory-account-port.js'

const HUB = 'hub-a'
const GRID_OF_A = 'Grid of A'
const NAMESPACES: readonly AccountNamespace[] = ['viewer.app', 'viewer.cameras', 'viewer.rows', 'viewer.grids', 'viewer.widgets', 'viewer.system-widgets']

function documents(port: MemoryAccountPort): Readonly<Record<string, AccountDocument | undefined>> {
  return Object.fromEntries(NAMESPACES.map((ns) => [ns, port.row(ns)?.value]))
}

/** One sign-in: the engine meets the account behind `port` and settles. */
async function signedIn(port: MemoryAccountPort): Promise<() => void> {
  const sync = createAccountSettingsSync({ port, sections: buildAccountSections(), storage: AsyncStorage })
  await sync.start(HUB)
  await sync.flush()
  return () => sync.stop()
}

/** Every account store away from its default. */
function editAsA(): void {
  const id = useGridStore.getState().createGrid(GRID_OF_A, 'Grid', HUB)
  useGridStore.getState().addGridCamera(id, 101)
  useWallSpansStore.getState().setSpans('all', 'landscape', { '101': { cw: 2, ch: 2 } })
  useLanguageStore.getState().setPreference('it')
  useReelFilterStore.getState().toggleClass('person', [])
  const { highlight } = useReelHighlightStore.getState()
  useReelHighlightStore.getState().applyAccount({ ...highlight, motion: !highlight.motion })
  useSystemWidgetsStore.getState().setDesigns([{ id: 's1' }])
  const { filter } = useEventsFilterStore.getState()
  useEventsFilterStore.getState().setShowStationary(!filter.showStationary)
}

beforeAll(async () => {
  await AsyncStorage.clear()
  useServerScopeStore.getState().bind(HUB)
  await Promise.all(
    [
      useSettingsStore,
      useLanguageStore,
      useReelFilterStore,
      useReelHighlightStore,
      useEventsFilterStore,
      useOverlayConfigStore,
      useAppPrefsStore,
      useCameraPrefsStore,
      useGridStore,
      useWallSpansStore,
      useWidgetDesignsStore,
      useSystemWidgetsStore,
    ].map((store) => store.getState().hydrate()),
  )
})

beforeEach(async () => {
  await forgetAccountCopies(HUB, 'everything')
})

afterEach(async () => {
  await forgetAccountCopies(HUB, 'everything')
})

describe('the account of the next person', () => {
  it('receives nothing of the previous one: no grid, no wall, no preference', async () => {
    const untouched = createMemoryAccountPort()
    ;(await signedIn(untouched))()
    await forgetAccountCopies(HUB, 'everything')

    const accountOfA = createMemoryAccountPort()
    editAsA()
    const signOutA = await signedIn(accountOfA)
    expect(JSON.stringify(accountOfA.row('viewer.grids')?.value)).toContain(GRID_OF_A)
    expect(accountOfA.row('viewer.grids')?.value).toMatchObject({ wallSpans: { all: {} } })
    expect(documents(accountOfA)['viewer.app']).not.toEqual(documents(untouched)['viewer.app'])
    signOutA()
    await forgetAccountCopies(HUB, 'synced')

    const accountOfB = createMemoryAccountPort()
    ;(await signedIn(accountOfB))()
    // Exactly what a device nobody ever used would have written.
    expect(documents(accountOfB)).toEqual(documents(untouched))
    expect(JSON.stringify(documents(accountOfB))).not.toContain(GRID_OF_A)
    expect(accountOfA.row('viewer.system-widgets')?.value).toEqual({ designs: [{ id: 's1' }] })
  })

  it('receives nothing of a person whose hub kept no account settings', async () => {
    editAsA()
    await forgetAccountCopies(HUB, 'everything')
    const accountOfB = createMemoryAccountPort()
    ;(await signedIn(accountOfB))()
    expect(JSON.stringify(documents(accountOfB))).not.toContain(GRID_OF_A)
    expect(useLanguageStore.getState().preference).toBe('system')
  })

  it('leaves the device half of the settings as it was', async () => {
    const { settings } = useSettingsStore.getState()
    useSettingsStore.setState({ settings: { ...settings, events: { ...settings.events, gridDensity: 'large' } } })
    await forgetAccountCopies(HUB, 'everything')
    expect(useSettingsStore.getState().settings.events.gridDensity).toBe('large')
  })
})

describe('the stored copies', () => {
  const accountKeys = STORAGE_KEY_LEVELS.filter((entry) => entry.level === 'account' && entry.match === 'per-hub')

  it('every account document of the hub is dropped: a new one must join the reset', async () => {
    expect(accountKeys.length).toBeGreaterThan(8)
    for (const { key } of accountKeys) await AsyncStorage.setItem(scopedStorageKey(key, HUB), '{}')
    await forgetAccountCopies(HUB, 'everything')
    const left: string[] = []
    for (const { key } of accountKeys) {
      if ((await AsyncStorage.getItem(scopedStorageKey(key, HUB))) !== null) left.push(key)
    }
    expect(left).toEqual([])
  })
})
