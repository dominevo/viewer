/**
 * The shell rail's expanded / collapsed choice: per device, absent = collapsed, never crashes on junk.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { beforeEach, describe, expect, it } from 'vitest'

import { SHELL_RAIL_STORAGE_KEY, parseShellRailExpanded, useShellRailStore } from '../shell-rail-store.js'
import { STORAGE_KEY_LEVELS } from '../storage-levels.js'

beforeEach(async () => {
  await AsyncStorage.clear()
  useShellRailStore.setState({ expanded: false, hydrated: false })
})

describe('parseShellRailExpanded', () => {
  it('reads only an explicit true', () => {
    expect(parseShellRailExpanded({ expanded: true })).toBe(true)
    expect(parseShellRailExpanded({ expanded: 'yes' })).toBe(false)
    expect(parseShellRailExpanded(null)).toBe(false)
    expect(parseShellRailExpanded('x')).toBe(false)
    expect(parseShellRailExpanded({})).toBe(false)
  })
})

describe('the store', () => {
  it('is collapsed when nothing was stored', async () => {
    await useShellRailStore.getState().hydrate()
    expect(useShellRailStore.getState().expanded).toBe(false)
  })

  it('persists a toggle and restores it on the next launch', async () => {
    useShellRailStore.getState().toggle()
    expect(useShellRailStore.getState().expanded).toBe(true)
    await Promise.resolve()
    useShellRailStore.setState({ expanded: false, hydrated: false })
    await useShellRailStore.getState().hydrate()
    expect(useShellRailStore.getState().expanded).toBe(true)
  })

  it('is declared as a device-level key', () => {
    const entry = STORAGE_KEY_LEVELS.find((k) => k.key === SHELL_RAIL_STORAGE_KEY)
    expect(entry?.level).toBe('device')
  })
})
