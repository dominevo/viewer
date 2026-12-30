/**
 * @vitest-environment jsdom
 *
 * planning#1368: the small window is asked of the page's own video. With the Dominevo protocol there is no other player
 * to try after that, so a refusal is said, and the picture stays.
 */
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import '../../app/i18n.js'
import type { PipStartResult } from '../../lib/pip-request.js'
import { useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { useSystemPip } from '../use-system-pip.js'

const notice = vi.hoisted(() => vi.fn())
vi.mock('../../components/ui/confirm.js', () => ({ useNotice: () => notice }))

async function ask(liveProtocol: 'hub' | 'webrtc', result: PipStartResult): Promise<void> {
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol } }))
  const goLive = vi.fn()
  const { result: pip } = renderHook(() =>
    useSystemPip({ mode: 'live', playerState: 'playing', goLive, startPip: async () => result }),
  )
  await act(async () => pip.current.request())
  expect(goLive).not.toHaveBeenCalled()
}

beforeEach(() => notice.mockClear())
afterEach(() => {
  cleanup()
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol: 'webrtc' } }))
})

it.each<PipStartResult>(['unavailable', 'unconfirmed'])('says that the window did not open: %s', async (result) => {
  await ask('hub', result)
  expect(notice.mock.calls).toEqual([
    [{ title: 'Picture in picture', message: 'The small window did not open. The picture stays here.' }],
  ])
})

it.each<['hub' | 'webrtc', PipStartResult]>([
  ['hub', 'started'],
  ['webrtc', 'unavailable'],
  ['webrtc', 'unconfirmed'],
])('says nothing with %s and %s', async (protocol, result) => {
  await ask(protocol, result)
  expect(notice).not.toHaveBeenCalled()
})

it.each(['on the way to live', 'on the way to the window'])('says nothing of a request that was abandoned %s', async (when) => {
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol: 'hub' } }))
  let answer = (): void => undefined
  const startPip = (): Promise<PipStartResult> => new Promise((done) => (answer = () => done('unconfirmed')))
  const mode = when === 'on the way to live' ? 'playback' : 'live'
  const { result: pip } = renderHook(() => useSystemPip({ mode, playerState: 'playing', goLive: vi.fn(), startPip }))
  await act(async () => pip.current.request())
  await act(async () => pip.current.abandon())
  await act(async () => answer())
  expect(notice).not.toHaveBeenCalled()
})
