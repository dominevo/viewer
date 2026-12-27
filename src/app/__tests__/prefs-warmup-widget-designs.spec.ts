/**
 * The widget designs are read at app start (planning#1353): nothing else hydrates the store, and an unhydrated one
 * has no account scope and no write to the iPhone widgets, so the design widget had nothing to pick.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useServerScopeStore, scopedStorageKey } from '../../store/server-scope.js'
import { WIDGET_DESIGNS_STORAGE_KEY, useWidgetDesignsStore } from '../../store/widget-designs-store.js'
import { SYSTEM_WIDGETS_STORAGE_KEY, useSystemWidgetsStore } from '../../store/system-widgets-store.js'

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

beforeEach(async () => {
  await AsyncStorage.clear()
  useWidgetDesignsStore.setState({ raw: undefined, hydrated: false, serverId: null })
  useSystemWidgetsStore.setState({ raw: undefined, hydrated: false, serverId: null })
  useServerScopeStore.setState({ serverId: 'hub-a' })
})

describe('prefs warmup', () => {
  it('hydrates the widget designs of the bound hub from its cache', async () => {
    await AsyncStorage.setItem(scopedStorageKey(WIDGET_DESIGNS_STORAGE_KEY, 'hub-a'), JSON.stringify([{ id: 'w1' }]))
    await AsyncStorage.setItem(scopedStorageKey(SYSTEM_WIDGETS_STORAGE_KEY, 'hub-a'), JSON.stringify([{ id: 's1' }]))
    await import('../prefs-warmup.js')
    await tick()
    await tick()
    const state = useWidgetDesignsStore.getState()
    expect(state.hydrated).toBe(true)
    expect(state.serverId).toBe('hub-a')
    expect(state.raw).toEqual([{ id: 'w1' }])
    expect(useSystemWidgetsStore.getState()).toMatchObject({ hydrated: true, serverId: 'hub-a', raw: [{ id: 's1' }] })
  })
})
