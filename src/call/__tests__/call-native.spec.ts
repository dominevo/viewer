/**
 * @vitest-environment jsdom
 *
 * An answered call whose sound is the system call's (planning#1756): the screen shows the picture and the native
 * words, and opens no talk and no audio of its own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { BackHandler } from 'react-native'

import { resetCallEnds } from '../call-over.js'
import en from '../../../locales/en.json'
import '../../app/i18n.js'
import { audioOwners } from '../../audio/audio-owners.js'
import { CallScreen } from '../../screens/CallScreen.js'
import { contribute } from '../../shell/contributions.js'
import { useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { mountScreen } from '../../testing/mount.js'
import { emitRemoved, routerCalls } from '../../testing/native-stubs/expo-router.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { noteAnsweredCall } from '../answered-ring.js'
import type { CallPassAnswer } from '../call-pass.js'
import { CallPlace } from '../CallPlace.js'
import { isFailedCallCamera } from '../failed-call-page.js'
import { attachRingPassConnection, followRingPasses, resetRingPasses } from '../ring-pass.js'
import { restartBlocker } from '../../activity/busy-work.js'

type Body = Readonly<Record<string, unknown>>
type Listener = (body: Body) => void

const { listeners, kit, replyToRing, intercom, liveViews, pinned, askPass, notice, picture, mounted } = vi.hoisted(() => {
  const listeners = new Map<string, Set<Listener>>()
  return {
    listeners,
    picture: { dies: false },
    mounted: { pictures: 0 },
    replyToRing: vi.fn(() => Promise.resolve(true)),
    intercom: vi.fn(() => ({ talking: false, busy: false, error: null, toggle: () => undefined })),
    liveViews: vi.fn<(props: Record<string, unknown>) => void>(),
    pinned: vi.fn<(isPinned: boolean) => void>(),
    askPass: vi.fn<(input: { readonly callId: string }) => Promise<CallPassAnswer>>(),
    notice: vi.fn(),
    kit: {
      isRingAvailable: true,
      hasRingSound: true,
      onRingEvent: (event: string, listener: Listener) => {
        const all = listeners.get(event) ?? new Set<Listener>()
        listeners.set(event, all.add(listener))
        return () => {
          all.delete(listener)
        }
      },
      ringCallState: vi.fn<(callId: string) => Promise<Body | null>>(),
      handRingPass: vi.fn(() => Promise.resolve(null)),
      setRingMuted: vi.fn(() => Promise.resolve()),
      startRingTalkService: vi.fn(() => Promise.resolve()),
      stopRingTalkService: vi.fn(() => Promise.resolve()),
      endRingCall: vi.fn(() => Promise.resolve()),
    },
  }
})
vi.mock('dominevo-push-kit', () => kit)
vi.mock('../ring-reply.js', () => ({ replyToRing }))
vi.mock('../../live/use-intercom.js', () => ({ useIntercom: intercom }))
vi.mock('../../live/LiveView.js', async () => {
  const react = await import('react')
  const { PinnedHubProtocol: Pinned } = await import('../../live/pinned-hub-protocol.js')
  return {
    LiveView: (props: Record<string, unknown>) => {
      react.useEffect(() => {
        mounted.pictures += 1
        return () => {
          mounted.pictures -= 1
        }
      }, [])
      liveViews(props)
      pinned(react.useContext(Pinned))
      if (picture.dies) throw new Error('the picture died')
      return null
    },
  }
})
vi.mock('../call-pass-adapter.js', () => ({
  callPassPort: { ask: askPass },
  hubProofAt: () => Promise.resolve('no-key'),
}))
vi.mock('../../components/ui/confirm.js', async (original) => ({
  ...(await original<typeof import('../../components/ui/confirm.js')>()),
  useNotice: () => notice,
}))
vi.mock('../../data/use-cameras.js', async (original) => ({
  ...(await original<typeof import('../../data/use-cameras.js')>()),
  useCameras: () => ({ data: [{ id: 7, name: 'Door', features: ['two-way-audio'] }] }),
}))
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

contribute({ callScreen: CallScreen })
let follow: ReturnType<typeof followRingPasses>

const emit = (event: string, body: Body): void =>
  act(() => {
    for (const listener of [...(listeners.get(event) ?? [])]) listener(body)
  })
const said = (callId: string, over: Body = {}): Body => ({ callId, deviceId: 7, state: 'live', muted: true, sound: 'on', ...over })
const replies = (): readonly unknown[] => replyToRing.mock.calls.map((call: readonly unknown[]) => call[0])
const isPictureUp = (): boolean => mounted.pictures > 0
const left = (): number => routerCalls().filter((c) => c.kind === 'back' || c.kind === 'replace').length
const has = (words: string): boolean => screen.queryByText(words) !== null

let calls = 0
async function open(state: Body = { state: 'connecting' }): Promise<{ readonly callId: string; readonly view: ReturnType<typeof mountScreen> }> {
  calls += 1
  const callId = `native-${calls}`
  noteAnsweredCall(callId, null, 'native')
  kit.ringCallState.mockResolvedValue(said(callId, state))
  const view = mountScreen(React.createElement(CallPlace, { deviceId: 7, callId }))
  await act(() => follow.read(callId))
  await waitFor(() => expect(kit.ringCallState).toHaveBeenCalledWith(callId))
  await act(async () => undefined)
  return { callId, view }
}

beforeEach(() => {
  resetCallEnds()
  vi.clearAllMocks()
  listeners.clear()
  picture.dies = false
  mounted.pictures = 0
  resetRingPasses()
  // What the shell does for every call: the screen keeps no pass of its own.
  follow = followRingPasses(kit, () => 1)
  attachRingPassConnection({ address: () => 'https://hub.example', person: () => 1 })
  askPass.mockResolvedValue({ status: 'refused', reason: 'unknown' })
})
afterEach(() => cleanup())

describe('a call with native sound', () => {
  it('opens no talk, holds the audio as a call, and its picture is muted and asks for no microphone', async () => {
    const { view } = await open()
    expect(intercom).not.toHaveBeenCalled()
    // The speech engine stops and refuses, and a restart to update waits.
    expect(audioOwners.held()).toEqual(['call'])
    expect(restartBlocker()).toBe('call')
    expect(liveViews.mock.calls.length).toBeGreaterThan(0)
    for (const [props] of liveViews.mock.calls) expect(props).toMatchObject({ muted: true, isTile: true })
    expect(kit.startRingTalkService).not.toHaveBeenCalled()
    // The sound goes on without the page, and so does its claim.
    view.unmount()
    expect(audioOwners.held()).toEqual(['call'])
  })

  it('the back button of Android hangs up, as the button on the screen does', async () => {
    setTestPlatform('android')
    const presses: Parameters<typeof BackHandler.addEventListener>[1][] = []
    const listen = vi.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
      presses.push(handler)
      return { remove: () => undefined }
    })
    const { callId } = await open({ state: 'live' })
    let isTaken: boolean | null | undefined
    act(() => {
      isTaken = presses.at(-1)?.({ type: 'hardwareBackPress', timeStamp: 0 })
    })
    expect(isTaken).toBe(true)
    await waitFor(() => expect(kit.endRingCall).toHaveBeenCalledWith(callId))
    expect(replies()).toEqual(['answer', 'decline'])
    expect(audioOwners.held()).toEqual([])
    expect(left()).toBe(1)
    listen.mockRestore()
    setTestPlatform('web')
  })

  it('a navigation that removes the page hangs up; a page only drawn away does not', async () => {
    const { callId, view } = await open({ state: 'live' })
    view.unmount()
    act(() => emitRemoved())
    await waitFor(() => expect(kit.endRingCall).toHaveBeenCalledWith(callId))
    expect(replies()).toEqual(['answer', 'decline'])
    expect(audioOwners.held()).toEqual([])
  })

  it('answered before JS was up: the state is read at mount, and a live one counts as answered', async () => {
    const { callId } = await open({ state: 'live' })
    expect(has('Microphone off. You can listen.')).toBe(true)
    expect(replies()).toEqual(['answer'])
    expect(replyToRing).toHaveBeenCalledWith('answer', { callId, serverId: null }, expect.anything())
  })

  it('a screen alone does not count as answered; native going live does, once', async () => {
    const { callId } = await open({ state: 'connecting' })
    expect(replyToRing).not.toHaveBeenCalled()
    emit('onRingCall', said(callId))
    emit('onRingCall', said(callId, { muted: false }))
    expect(replies()).toEqual(['answer'])
    expect(has('Microphone on')).toBe(true)
  })

  it('a change of the setting during the call changes nothing in it', async () => {
    const { callId } = await open({ state: 'live' })
    act(() => useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol: 'webrtc' } })))
    emit('onRingCall', said(callId, { muted: false }))
    expect(intercom).not.toHaveBeenCalled()
    expect(has('Microphone on')).toBe(true)
  })

  it('an event of another call is not heard', async () => {
    await open({ state: 'live' })
    emit('onRingCall', said('an-older-call', { state: 'reconnecting' }))
    expect(has('Reconnecting…')).toBe(false)
    expect(has('Microphone off. You can listen.')).toBe(true)
  })

  it('an event that comes before the read answers is the newer one', async () => {
    let read: (body: Body) => void = () => undefined
    noteAnsweredCall('slow', null, 'native')
    kit.ringCallState.mockImplementation(() => new Promise((resolve) => (read = resolve)))
    mountScreen(React.createElement(CallPlace, { deviceId: 7, callId: 'slow' }))
    await waitFor(() => expect(kit.ringCallState).toHaveBeenCalled())
    emit('onRingCall', said('slow', { state: 'reconnecting' }))
    await act(async () => read(said('slow')))
    expect(has('Reconnecting…')).toBe(true)
  })

  it('the button opens the native microphone', async () => {
    const { callId } = await open({ state: 'live' })
    fireEvent.click(screen.getByTestId('call-mic'))
    await waitFor(() => expect(kit.setRingMuted).toHaveBeenCalledWith(callId, false))
  })

  it('a refused microphone is said, and the button leads to the settings', async () => {
    const { Linking } = await import('react-native')
    const settings = vi.fn(() => Promise.resolve())
    Object.assign(Linking, { openSettings: settings })
    await open({ state: 'live', microphoneDenied: true })
    expect(has('Microphone not allowed. Unmute to open the settings.')).toBe(true)
    fireEvent.click(screen.getByTestId('call-mic'))
    expect(settings).toHaveBeenCalledTimes(1)
    expect(kit.setRingMuted).not.toHaveBeenCalled()
  })

  it('a second ring answered during it: the first is hung up once, the second is its own', async () => {
    noteAnsweredCall('one', null, 'native')
    noteAnsweredCall('two', null, 'native')
    kit.ringCallState.mockImplementation(async (callId) => said(callId))
    const Page = (): React.JSX.Element => {
      const [callId, setCallId] = React.useState('one')
      const next = React.createElement('button', { 'data-testid': 'second-ring', onClick: () => setCallId('two') })
      return React.createElement(React.Fragment, null, next, React.createElement(CallPlace, { deviceId: 7, callId }))
    }
    mountScreen(React.createElement(Page))
    await waitFor(() => expect(replies()).toEqual(['answer']))
    fireEvent.click(screen.getByTestId('second-ring'))
    await waitFor(() => expect(replies()).toEqual(['answer', 'decline', 'answer']))
    await waitFor(() => expect(kit.endRingCall).toHaveBeenCalledWith('one'))
    emit('onRingCall', said('one', { state: 'ended', end: 'hung-up' }))
    expect(has('Call ended.')).toBe(false)
    expect(kit.endRingCall).toHaveBeenCalledTimes(1)
  })

  it('native ends while it reconnects: the page closes, and nothing turns to WebRTC', async () => {
    const { callId } = await open({ state: 'reconnecting' })
    emit('onRingCall', said(callId, { state: 'ended', end: 'connection-lost' }))
    emit('onRingEnded', { callId, cause: 'remote' })
    expect(left()).toBe(1)
    expect(intercom).not.toHaveBeenCalled()
    expect(audioOwners.held()).not.toContain('call')
    expect(replies()).toEqual(['decline'])
    expect(notice).not.toHaveBeenCalled()
  })

  it('a hub without sound-only: the page closes, and the person is told to update it', async () => {
    const { callId } = await open({ state: 'connecting' })
    emit('onRingCall', said(callId, { state: 'ended', end: 'hub-too-old' }))
    emit('onRingEnded', { callId, cause: 'remote' })
    expect(left()).toBe(1)
    expect(notice.mock.calls).toEqual([[expect.objectContaining({ message: 'Call ended: update the hub.' })]])
  })

  it('over before anybody listened: the page stays to say why, tells the hub once, and is left by the button', async () => {
    const { callId } = await open({ state: 'ended', end: 'hub-too-old' })
    expect(has('Call ended: update the hub.')).toBe(true)
    expect(replies()).toEqual(['decline'])
    expect(left()).toBe(0)
    expect(screen.queryByTestId('call-mic')).toBeNull()
    fireEvent.click(screen.getByTestId('call-hangup'))
    emit('onRingEnded', { callId, cause: 'remote' })
    expect(left()).toBe(1)
    expect(replies()).toEqual(['decline'])
  })

  it('over before the screen has loaded: the screen still comes, with the reason', async () => {
    let arrive: () => void = () => undefined
    const code = new Promise<{ readonly default: typeof CallScreen }>((resolve) => (arrive = () => resolve({ default: CallScreen })))
    contribute({ callScreen: React.lazy(() => code) })
    await open({ state: 'ended', end: 'failed', failure: 'not-connected' })
    await act(async () => arrive())
    expect(has(en.v2.call.failedConnect)).toBe(true)
    contribute({ callScreen: CallScreen })
  })

  const failure = (callId: string, over: Body = {}): Body => said(callId, { state: 'ended', end: 'failed', failure: 'not-connected', ...over })

  it('a call that could not connect keeps its screen: one sentence, open the camera, close, and the audio given back', async () => {
    const { callId } = await open({ state: 'connecting' })
    emit('onRingCall', failure(callId))
    emit('onRingEnded', { callId, cause: 'remote' })
    expect(left()).toBe(0)
    expect(has(en.v2.call.failedConnect)).toBe(true)
    expect(screen.queryByTestId('call-mic')).toBeNull()
    expect(screen.queryByTestId('call-hangup')).toBeNull()
    expect(screen.getByText(en.v2.common.close)).toBeTruthy()
    expect(audioOwners.held()).toEqual([])
    await waitFor(() => expect(kit.stopRingTalkService).toHaveBeenCalled())
    expect(kit.endRingCall).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('call-close-failed'))
    expect(left()).toBe(1)
    expect(replies()).toEqual(['decline'])
  })

  it('a lost connection says so, and Open the camera goes to the camera\'s live view', async () => {
    const { callId } = await open({ state: 'live' })
    emit('onRingCall', failure(callId, { end: 'connection-lost', failure: 'lost' }))
    emit('onRingEnded', { callId, cause: 'remote' })
    expect(has(en.v2.call.failedLost)).toBe(true)
    fireEvent.click(screen.getByTestId('call-open-camera'))
    expect(routerCalls().filter((c) => c.kind === 'replace').map((c) => c.target)).toEqual(['/camera/7'])
    expect(routerCalls().filter((c) => c.kind === 'back')).toEqual([])
  })

  it('a failed call mounts no picture, so the camera can sleep, and keeps the failed page for a tap', async () => {
    const { callId } = await open({ state: 'live' })
    expect(isPictureUp()).toBe(true)
    expect(isFailedCallCamera('/camera/7')).toBe(false)
    emit('onRingCall', failure(callId, { end: 'connection-lost', failure: 'lost' }))
    expect(isPictureUp()).toBe(false)
    expect(isFailedCallCamera('/camera/7')).toBe(true)
    cleanup()
    expect(isFailedCallCamera('/camera/7')).toBe(false)
  })

  it('a ring the hub takes back leaves the page and says nothing', async () => {
    const { callId } = await open({ state: 'connecting' })
    emit('onRingCall', said(callId, { state: 'ended', end: 'cancelled' }))
    emit('onRingEnded', { callId, cause: 'remote' })
    expect(left()).toBe(1)
  })

  it('hung up on the screen: the system call ends and the hub hears of it once', async () => {
    const { callId, view } = await open({ state: 'live' })
    fireEvent.click(screen.getByTestId('call-hangup'))
    emit('onRingEnded', { callId, cause: 'hangup' })
    view.unmount()
    await waitFor(() => expect(kit.endRingCall).toHaveBeenCalledWith(callId))
    expect(kit.endRingCall).toHaveBeenCalledTimes(1)
    expect(replies()).toEqual(['answer', 'decline'])
  })

  it('a picture that dies ends nothing: the sound is not the page\'s', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    picture.dies = true
    const { callId } = await open({ state: 'live' })
    expect(liveViews).toHaveBeenCalled()
    expect(kit.endRingCall).not.toHaveBeenCalled()
    expect(left()).toBe(0)
    expect(audioOwners.held()).toEqual(['call'])
    fireEvent.click(screen.getByTestId('call-mic'))
    await waitFor(() => expect(kit.setRingMuted).toHaveBeenCalledWith(callId, false))
    expect(screen.getByTestId('call-hangup')).toBeTruthy()
    logged.mockRestore()
  })

  it('a screen that cannot be drawn ends nothing either, and keeps the hang up', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    contribute({
      callScreen: () => {
        throw new Error('no screen')
      },
    })
    const { callId } = await open({ state: 'live' })
    expect(kit.endRingCall).not.toHaveBeenCalled()
    expect(has(en.v2.call.notDrawnGoesOn)).toBe(true)
    fireEvent.click(screen.getByTestId('call-hangup'))
    await waitFor(() => expect(kit.endRingCall).toHaveBeenCalledWith(callId))
    contribute({ callScreen: CallScreen })
    logged.mockRestore()
  })

  it('a binary that cannot carry the sound says so, and does not fall back to WebRTC', async () => {
    noteAnsweredCall('old-binary', null, 'needs-update')
    mountScreen(React.createElement(CallPlace, { deviceId: 7, callId: 'old-binary' }))
    await act(async () => undefined)
    expect(has('Update the app to hear this call.')).toBe(true)
    expect(intercom).not.toHaveBeenCalled()
    expect(screen.queryByTestId('call-mic')).toBeNull()
    expect(audioOwners.held()).not.toContain('call')
    expect(replyToRing).not.toHaveBeenCalled()
  })

  it('the words for a refused talk come from native, and the next press clears them', async () => {
    const { callId } = await open({ state: 'live' })
    emit('onRingTalkRefused', { callId: 'an-older-call', reason: 'busy' })
    expect(has('Microphone off. You can listen.')).toBe(true)
    emit('onRingTalkRefused', { callId, reason: 'busy' })
    expect(has(en.native.watch.talk.busy)).toBe(true)
    emit('onRingTalkRefused', { callId, reason: 'camera-asleep' })
    expect(has(en.v2.live.refused.asleep)).toBe(true)
    emit('onRingTalkRefused', { callId, reason: 'something-new' })
    expect(has(en.native.walkie.failed)).toBe(true)
    fireEvent.click(screen.getByTestId('call-mic'))
    expect(has('Microphone off. You can listen.')).toBe(true)
  })

  it('the picture of such a call stays on the hub\'s protocol, whatever is chosen', async () => {
    useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol: 'webrtc' } }))
    await open({ state: 'live' })
    expect(pinned.mock.calls.length).toBeGreaterThan(0)
    for (const [isPinned] of pinned.mock.calls) expect(isPinned).toBe(true)
  })

  it('a call whose native pass works asks the hub for none', async () => {
    const { callId } = await open({ state: 'live' })
    emit('onRingCall', said(callId, { needsPass: false }))
    await act(async () => undefined)
    expect(askPass).not.toHaveBeenCalled()
    expect(kit.handRingPass).not.toHaveBeenCalled()
  })

  it('native says it needs a pass, at mount or later: one is asked for on the connected address and handed', async () => {
    askPass.mockResolvedValue({ status: 'ok', deviceId: 7, talk: true, token: 'tok', expiresAt: Date.now() + 600_000 })
    const { callId } = await open({ state: 'connecting', needsPass: true })
    await waitFor(() => expect(kit.handRingPass).toHaveBeenCalledTimes(1))
    expect(kit.handRingPass).toHaveBeenCalledWith(callId, expect.any(String), 'tok', 7, expect.any(Number))
    emit('onRingCall', said(callId, { needsPass: false }))
    emit('onRingCall', said(callId, { needsPass: true, state: 'reconnecting' }))
    await waitFor(() => expect(kit.handRingPass).toHaveBeenCalledTimes(2))
  })

  it('a second ring asks for its own pass', async () => {
    await open({ state: 'connecting', needsPass: true })
    await waitFor(() => expect(askPass).toHaveBeenCalledTimes(1))
    cleanup()
    const { callId } = await open({ state: 'connecting', needsPass: true })
    await waitFor(() => expect(askPass).toHaveBeenCalledTimes(2))
    expect(askPass).toHaveBeenLastCalledWith(expect.objectContaining({ callId }))
  })

  it('a hub that cannot give the pass: the person is told to update it, not left with a silent end', async () => {
    askPass.mockResolvedValue({ status: 'not-supported' })
    const { callId } = await open({ state: 'connecting', needsPass: true })
    await waitFor(() => expect(askPass).toHaveBeenCalled())
    await act(async () => undefined)
    emit('onRingCall', said(callId, { state: 'ended', end: 'failed' }))
    emit('onRingEnded', { callId, cause: 'remote' })
    expect(notice.mock.calls).toEqual([[expect.objectContaining({ message: 'Call ended: update the hub.' })]])
  })

  it('an end that has nothing to do with the pass keeps its own words', async () => {
    askPass.mockResolvedValue({ status: 'not-supported' })
    const { callId } = await open({ state: 'connecting', needsPass: true })
    await waitFor(() => expect(askPass).toHaveBeenCalled())
    await act(async () => undefined)
    emit('onRingCall', said(callId, { state: 'ended', end: 'interrupted' }))
    emit('onRingEnded', { callId, cause: 'remote' })
    expect(notice).not.toHaveBeenCalled()
  })
})
