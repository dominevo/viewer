/**
 * @vitest-environment jsdom
 *
 * planning#1368: who decides "Automatic". The hub does with its own protocol chosen, when it has said that it can; in
 * every other case the app's rule for the route holds.
 */
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'

import { type LiveProtocol, useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { useHubWordStore } from '../../store/hub-word-store.js'
import { useServerScopeStore } from '../../store/server-scope.js'
import { useAutoByHub } from '../use-auto-by-hub.js'

const choose = (liveProtocol: LiveProtocol): void =>
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol } }))

afterEach(() => {
  cleanup()
  choose('webrtc')
  useHubWordStore.setState({ serverId: null, features: null })
  useServerScopeStore.getState().bind(null)
})

it.each<[LiveProtocol, readonly string[] | null, boolean]>([
  ['hub', ['auto'], true],
  ['hub', [], false],
  ['hub', null, false],
  ['webrtc', ['auto'], false],
])('with %s chosen and the hub saying %j: %s', (protocol, features, byHub) => {
  choose(protocol)
  useServerScopeStore.getState().bind('hub-a')
  useHubWordStore.setState({ serverId: 'hub-a', features })
  expect(renderHook(() => useAutoByHub()).result.current).toBe(byHub)
})

it('takes no other hub’s word, and follows what is heard', () => {
  choose('hub')
  useServerScopeStore.getState().bind('hub-a')
  useHubWordStore.setState({ serverId: 'hub-b', features: ['auto'] })
  const { result } = renderHook(() => useAutoByHub())
  expect(result.current).toBe(false)
  act(() => useHubWordStore.setState({ serverId: 'hub-a', features: ['auto'] }))
  expect(result.current).toBe(true)
})
