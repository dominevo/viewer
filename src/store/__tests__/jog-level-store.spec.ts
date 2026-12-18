import { describe, it, expect, beforeEach } from 'vitest'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { JOG_LEVEL_STORAGE_KEY, useJogLevelStore } from '../jog-level-store.js'
import { STORAGE_KEY_LEVELS } from '../storage-levels.js'
import { DEFAULT_JOG_LEVEL_MS } from '../../recording/jog-level.js'

beforeEach(async () => {
  await AsyncStorage.clear()
  useJogLevelStore.setState({ levelMs: DEFAULT_JOG_LEVEL_MS, hydrated: false })
})

describe('the persisted jog level', () => {
  it('is declared as a device-level key (this install)', () => {
    expect(STORAGE_KEY_LEVELS).toContainEqual(
      expect.objectContaining({ key: JOG_LEVEL_STORAGE_KEY, match: 'exact', level: 'device' }),
    )
  })

  it('is 10 s until something is stored', async () => {
    await useJogLevelStore.getState().hydrate()
    expect(useJogLevelStore.getState().levelMs).toBe(10_000)
  })

  it('is written on a pick and read back on the next launch', async () => {
    useJogLevelStore.getState().setLevel(30_000)
    expect(await AsyncStorage.getItem(JOG_LEVEL_STORAGE_KEY)).toBe('30000')
    useJogLevelStore.setState({ levelMs: DEFAULT_JOG_LEVEL_MS, hydrated: false })
    await useJogLevelStore.getState().hydrate()
    expect(useJogLevelStore.getState().levelMs).toBe(30_000)
  })

  it('reads a value that is no level as the default', async () => {
    await AsyncStorage.setItem(JOG_LEVEL_STORAGE_KEY, '7000')
    await useJogLevelStore.getState().hydrate()
    expect(useJogLevelStore.getState().levelMs).toBe(10_000)
  })
})
