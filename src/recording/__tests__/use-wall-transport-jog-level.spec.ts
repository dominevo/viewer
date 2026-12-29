/**
 * @vitest-environment jsdom
 *
 * A wall jog before the playback bar mounts uses the STORED level: the wall
 * transport hydrates the jog-level store itself.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import type { PlaybackMachine } from '@dominevo/ui-library/playback'

import { useWallTransport } from '../use-wall-transport.js'
import { JOG_LEVEL_STORAGE_KEY, useJogLevelStore } from '../../store/jog-level-store.js'
import { DEFAULT_JOG_LEVEL_MS } from '../../lib/jog-level.js'

beforeEach(async () => {
  await AsyncStorage.clear()
  useJogLevelStore.setState({ levelMs: DEFAULT_JOG_LEVEL_MS, hydrated: false })
})

describe('the wall transport jog', () => {
  it('uses the stored level without the bar having mounted', async () => {
    await AsyncStorage.setItem(JOG_LEVEL_STORAGE_KEY, '30000')
    const seek = vi.fn()
    const machine = {
      state: { playhead: 1_000_000, mode: 'playback', seekTarget: null, liveLocked: false, selectionAnchor: null },
      seek,
    } as unknown as PlaybackMachine
    const { result } = renderHook(() => useWallTransport(machine, vi.fn()))
    await waitFor(() => expect(useJogLevelStore.getState().levelMs).toBe(30_000))
    await waitFor(() => {
      result.current.onJogForward()
      expect(seek).toHaveBeenLastCalledWith(1_030_000, 'timeline')
    })
  })
})
