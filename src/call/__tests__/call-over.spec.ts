/**
 * @vitest-environment jsdom
 *
 * The hub is told once that an answered call is over, and only when it is (planning#1756): its hang-up from the phone
 * that answered ends the call there, so nothing that leaves the call on may send it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { AppState, type AppStateStatus } from 'react-native'

import '../../app/i18n.js'
import { audioOwners } from '../../audio/audio-owners.js'
import { CallScreen } from '../../screens/CallScreen.js'
import { contribute } from '../../shell/contributions.js'
import { mountScreen } from '../../testing/mount.js'
import { noteAnsweredCall } from '../answered-ring.js'
import { resetCallEnds } from '../call-over.js'
import { CallPlace } from '../CallPlace.js'
import type { CallSound } from '../call-sound.js'
import { followRingPasses, resetRingPasses } from '../ring-pass.js'

type Body = Readonly<Record<string, unknown>>

const { listeners, kit, replyToRing, picture } = vi.hoisted(() => {
  const listeners = new Map<string, Set<(body: Body) => void>>()
  return {
    listeners,
    picture: { dies: false },
    replyToRing: vi.fn(() => Promise.resolve(true)),
    kit: {
      isRingAvailable: true,
      hasRingSound: true,
      onRingEvent: (event: string, listener: (body: Body) => void) => {
        const all = listeners.get(event) ?? new Set()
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
vi.mock('../call-pass-adapter.js', () => ({ callPassPort: { ask: () => new Promise(() => undefined) }, hubProofAt: () => Promise.resolve('no-key') }))
vi.mock('../../live/use-intercom.js', () => ({ useIntercom: () => ({ talking: false, busy: false, error: null, toggle: () => undefined }) }))
vi.mock('../../live/use-page-intercom.js', () => ({
  usePageIntercom: () => ({ isThere: true, controller: { talking: false, busy: false, error: null, toggle: () => undefined } }),
}))
vi.mock('../../live/LiveView.js', () => ({
  LiveView: () => {
    if (picture.dies) throw new Error('the picture died')
    return null
  },
}))
vi.mock('../../data/use-cameras.js', async (original) => ({
  ...(await original<typeof import('../../data/use-cameras.js')>()),
  useCameras: () => ({ data: [{ id: 7, name: 'Door', features: ['two-way-audio'] }] }),
}))
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

contribute({ callScreen: CallScreen })

const emit = (event: string, body: Body): void =>
  act(() => {
    for (const listener of [...(listeners.get(event) ?? [])]) listener(body)
  })
const told = (callId: string): number =>
  replyToRing.mock.calls.filter((call: readonly unknown[]) => call[0] === 'decline' && JSON.stringify(call[1]).includes(`"${callId}"`)).length
const state = (callId: string, over: Body = {}): Body => ({ callId, deviceId: 7, state: 'live', muted: true, sound: 'on', ...over })

let calls = 0
async function answer(sound: CallSound, over: Body = {}) {
  calls += 1
  const callId = `end-${calls}`
  noteAnsweredCall(callId, 'server-1', sound)
  kit.ringCallState.mockResolvedValue(sound === 'native' ? state(callId, over) : null)
  const view = mountScreen(React.createElement(CallPlace, { deviceId: 7, callId }))
  await waitFor(() => expect(listeners.get('onRingEnded')?.size).toBeGreaterThan(1))
  if (sound === 'native') emit('onRingCall', state(callId, over))
  await act(async () => undefined)
  return { callId, view }
}

beforeEach(() => {
  vi.clearAllMocks()
  listeners.clear()
  picture.dies = false
  resetRingPasses()
  resetCallEnds()
  followRingPasses(kit, () => 1)
})
afterEach(() => cleanup())

describe('an answered call that is really over', () => {
  it.each<CallSound>(['webrtc', 'page', 'native'])('%s: hung up on the screen, the hub is told once', async (sound) => {
    const { callId, view } = await answer(sound)
    fireEvent.click(screen.getByTestId('call-hangup'))
    emit('onRingEnded', { callId, cause: 'hangup' })
    emit('onRingCall', state(callId, { state: 'ended', end: 'hung-up' }))
    view.unmount()
    expect(told(callId)).toBe(1)
    expect(replyToRing).toHaveBeenCalledWith('decline', { callId, serverId: 'server-1' }, expect.anything())
    expect(audioOwners.held()).toEqual([])
  })

  it.each<CallSound>(['webrtc', 'native'])("%s: ended on the system's screen or by a headset", async (sound) => {
    const { callId } = await answer(sound)
    emit('onRingEnded', { callId, cause: 'declined' })
    expect(told(callId)).toBe(1)
    expect(audioOwners.held()).toEqual([])
  })

  it("native: ended by the phone's own bound", async () => {
    const { callId } = await answer('native')
    emit('onRingCall', state(callId, { state: 'ended', end: 'too-long' }))
    emit('onRingEnded', { callId, cause: 'remote' })
    expect(told(callId)).toBe(1)
  })

  it('native with its own credential tells the hub itself: the app sends nothing', async () => {
    const { callId } = await answer('native', { tellsHub: true })
    fireEvent.click(screen.getByTestId('call-hangup'))
    emit('onRingEnded', { callId, cause: 'hangup' })
    expect(told(callId)).toBe(0)
  })

  it('webrtc: the page left ends it, as its sound goes with the page', async () => {
    const { callId, view } = await answer('webrtc')
    view.unmount()
    expect(told(callId)).toBe(1)
  })

  it('a second call answered ends the first one, once', async () => {
    const first = await answer('native')
    first.view.unmount()
    const second = await answer('native')
    await waitFor(() => expect(kit.endRingCall).toHaveBeenCalledWith(first.callId))
    expect([told(first.callId), told(second.callId)]).toEqual([1, 0])
    expect(audioOwners.held()).toEqual(['call'])
  })
})

describe('an answered call that goes on: the hub hears no hang-up', () => {
  it('the screen goes to the background and comes back', async () => {
    const changes: ((state: AppStateStatus) => void)[] = []
    vi.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      changes.push(listener)
      return { remove: () => undefined }
    })
    const { callId } = await answer('native')
    act(() => {
      for (const change of changes) change('background')
      for (const change of changes) change('active')
    })
    expect(told(callId)).toBe(0)
  })

  it('the system hands the call over to the app, which hears it answered again', async () => {
    const { callId } = await answer('native')
    emit('onRingAnswered', { callId, deviceId: 7 })
    emit('onRingCall', state(callId, { state: 'reconnecting' }))
    expect(told(callId)).toBe(0)
  })

  it('native: the call page goes while the sound goes on, and the call keeps its claim until it ends', async () => {
    const { callId, view } = await answer('native')
    view.unmount()
    expect(told(callId)).toBe(0)
    expect(kit.endRingCall).not.toHaveBeenCalled()
    expect(audioOwners.held()).toEqual(['call'])
    emit('onRingEnded', { callId, cause: 'hangup' })
    expect(told(callId)).toBe(1)
    expect(audioOwners.held()).toEqual([])
  })

  it('native: the picture fails', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    picture.dies = true
    const { callId } = await answer('native')
    expect(told(callId)).toBe(0)
    logged.mockRestore()
  })

  it('a second ring is declined while the first goes on', async () => {
    const { callId } = await answer('native')
    emit('onRingCall', { callId: 'other', deviceId: 8, state: 'ringing' })
    emit('onRingEnded', { callId: 'other', cause: 'declined' })
    expect([told(callId), told('other')]).toEqual([0, 0])
    expect(audioOwners.held()).toEqual(['call'])
  })
})

describe('native sound that goes live after its page is gone', () => {
  it('still counts as answered on the hub, once', async () => {
    const { callId, view } = await answer('native', { state: 'connecting' })
    view.unmount()
    emit('onRingCall', state(callId))
    emit('onRingCall', state(callId, { muted: false }))
    expect(replyToRing.mock.calls.map((call: readonly unknown[]) => call[0])).toEqual(['answer'])
  })
})
