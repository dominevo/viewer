/**
 * @vitest-environment jsdom
 *
 * planning#1368: the app's camera page, mounted. While its picture is on the hub's media connection the talk button
 * talks through the page; in every other case, and in an answered call, through the app's own session as ever.
 */
import { act, cleanup } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import '../../app/i18n.js'
import { audioOwners } from '../../audio/audio-owners.js'
import { forgetLivePlane, learnLivePlane } from '../../connection/live-plane/live-plane.js'
import { useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { resetStubConnection } from '../../testing/connection-stub.js'
import { hubCalls } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { emitWebViewMessage, emitWebViewTermination, injectedWebViewScripts, resetWebViewStub } from '../../testing/webview-control.js'
import { LiveViewWebView } from '../LiveViewWebView.js'
import { type IntercomController, useIntercom } from '../use-intercom.js'

const session = vi.hoisted(() => ({ steps: [] as string[] }))
vi.mock('../../audio/audio-session.js', () => ({
  configureForIntercom: async () => void session.steps.push('intercom'),
  configureForPlayback: async () => void session.steps.push('playback'),
  hasAudioSessionControl: () => true,
}))
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const talk: { now: IntercomController | null } = { now: null }
function Screen({ ringCall }: { readonly ringCall: boolean }): React.ReactElement {
  const controller = useIntercom(101, ringCall)
  React.useEffect(() => {
    talk.now = controller
  })
  return React.createElement(LiveViewWebView, { deviceId: 101, muted: true })
}
const micCommands = (): string[] =>
  injectedWebViewScripts().flatMap((script) => /\.setMic\((true|false)\)/.exec(script)?.[1] ?? [])
const nativeSessions = (): number => hubCalls().filter(({ path }) => path === 'intercom.startSession').length
const says = (message: object): void => act(() => emitWebViewMessage(message))
async function press(): Promise<void> {
  await act(async () => talk.now?.toggle())
}
async function open(protocol: 'hub' | 'webrtc', ringCall = false): Promise<void> {
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol: protocol } }))
  if (protocol === 'hub') learnLivePlane(async () => 'offered')
  await act(async () => undefined)
  mountScreen(React.createElement(Screen, { ringCall }), {
    hub: { 'intercom.startSession': () => new Promise(() => undefined), 'turnProvider.getTurnServers': () => [] },
  })
  await act(async () => undefined)
}

beforeEach(() => {
  resetStubConnection()
  resetWebViewStub()
  session.steps = []
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterEach(() => {
  cleanup()
  forgetLivePlane()
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol: 'webrtc' } }))
  vi.restoreAllMocks()
})

it('talks through the page, with the sound session around it, and opens no session of its own', async () => {
  await open('hub')
  await press()
  expect(session.steps).toEqual(['intercom'])
  expect(audioOwners.held()).toContain('intercom')
  expect(micCommands()).toEqual(['true'])
  says({ type: 'micState', state: 'talking' })
  expect(talk.now).toMatchObject({ talking: true, busy: false })
  await press()
  expect(micCommands()).toEqual(['true', 'false'])
  says({ type: 'micState', state: 'idle' })
  expect(talk.now?.talking).toBe(false)
  expect(session.steps).toEqual(['intercom', 'playback'])
  expect(audioOwners.held()).not.toContain('intercom')
  expect(nativeSessions()).toBe(0)
})

it('says why the page cannot talk there, and does nothing else', async () => {
  await open('hub')
  await press()
  says({ type: 'micState', state: 'error', reason: 'talk-no-microphone' })
  expect(talk.now).toMatchObject({ talking: false, busy: false, error: 'talk-no-microphone' })
  expect(nativeSessions()).toBe(0)
})

it('uses the app’s own session when WebRTC is the protocol', async () => {
  await open('webrtc')
  await press()
  expect(nativeSessions()).toBe(1)
  expect(micCommands()).toEqual([])
})

it('uses it in an answered call, whose sound is the system’s', async () => {
  await open('hub', true)
  await press()
  expect(nativeSessions()).toBe(1)
  expect(micCommands()).toEqual([])
})

it('lets the talk go when the page gets a new web view, and does not open the microphone again', async () => {
  await open('hub')
  await press()
  says({ type: 'micState', state: 'talking' })
  act(() => emitWebViewTermination())
  expect(talk.now).toMatchObject({ talking: false, busy: false })
  expect(audioOwners.held()).not.toContain('intercom')
  expect(session.steps).toEqual(['intercom', 'playback'])
  says({ type: 'state', state: 'playing', deviceId: 101 })
  expect(micCommands()).toEqual(['true'])
})

