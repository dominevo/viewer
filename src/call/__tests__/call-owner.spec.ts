/**
 * @vitest-environment jsdom
 *
 * Who answers for the call in the system while its screen loads (planning#909): the place does, from its first render.
 * The hub is told one thing per call: `answer` once the screen is there, `decline` when the call is over before that,
 * because an answer stops every other phone and cannot be taken back.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { Platform } from 'react-native'

import { resetCallEnds } from '../call-over.js'
import { audioOwners } from '../../audio/audio-owners.js'
import { contribute, type CallScreenProps } from '../../shell/contributions.js'
import { mountScreen } from '../../testing/mount.js'
import { routerCalls } from '../../testing/native-stubs/expo-router.js'
import { noteAnsweredCall } from '../answered-ring.js'
import { CallPlace } from '../CallPlace.js'

type RingListener = (body: Readonly<Record<string, unknown>>) => void
type Loaded = { readonly default: React.ComponentType<CallScreenProps> }

const { ring, kit, replyToRing } = vi.hoisted(() => {
  const listeners = new Map<string, Set<(body: Readonly<Record<string, unknown>>) => void>>()
  return {
    ring: { listeners },
    replyToRing: vi.fn(() => Promise.resolve(true)),
    kit: {
      isRingAvailable: true,
      onRingEvent: (event: string, listener: (body: Readonly<Record<string, unknown>>) => void) => {
        const all = listeners.get(event) ?? new Set()
        listeners.set(event, all.add(listener))
        return () => { all.delete(listener) }
      },
      startRingTalkService: vi.fn(() => Promise.resolve()),
      stopRingTalkService: vi.fn(() => Promise.resolve()),
      endRingCall: vi.fn(() => Promise.resolve()),
      setRingMuted: vi.fn(() => Promise.resolve()),
    },
  }
})
vi.mock('dominevo-push-kit', () => kit)
vi.mock('../ring-reply.js', () => ({ replyToRing }))
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const ended = (): ReadonlySet<RingListener> => ring.listeners.get('onRingEnded') ?? new Set()
const systemEnds = (callId: string): void => act(() => { for (const listener of [...ended()]) listener({ callId, cause: 'hangup' }) })
const replies = (): readonly unknown[] => replyToRing.mock.calls.map((call: readonly unknown[]) => call[0])
const left = (): number => routerCalls().filter((c) => c.kind === 'back' || c.kind === 'replace').length

const Screen = (): React.JSX.Element => React.createElement('div', { 'data-testid': 'call-screen' })
/** A screen whose code arrives when the spec says so, or never. */
function loadsLater(): { readonly arrive: () => Promise<void>; readonly fail: () => Promise<void> } {
  let settle: { ok: (loaded: Loaded) => void; no: (error: Error) => void } | null = null
  const code = new Promise<Loaded>((ok, no) => { settle = { ok, no } })
  contribute({ callScreen: React.lazy(() => code) })
  return {
    arrive: () => act(async () => settle?.ok({ default: Screen })),
    fail: () => act(async () => settle?.no(new Error('the file is gone'))),
  }
}

let calls = 0
/** An answered call on its place, with the place already listening to the system. */
async function answer(): Promise<{ readonly callId: string; readonly view: ReturnType<typeof mountScreen> }> {
  calls += 1
  const callId = `call-${calls}`
  noteAnsweredCall(callId, 'server-1')
  const view = mountScreen(React.createElement(CallPlace, { deviceId: 7, callId }))
  await waitFor(() => expect(ended().size).toBe(1))
  return { callId, view }
}

beforeEach(() => {
  resetCallEnds()
  vi.clearAllMocks()
  ring.listeners.clear()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('an answered call whose screen is still loading', () => {
  it('holds the audio, and has told the hub nothing', async () => {
    loadsLater()
    await answer()
    expect(audioOwners.held()).toEqual(['call'])
    expect(replyToRing).not.toHaveBeenCalled()
  })

  it('ended by the system: it leaves, frees the audio, ends nothing twice, and the screen never opens', async () => {
    const code = loadsLater()
    const { callId } = await answer()
    systemEnds(callId)
    expect(audioOwners.isBusy()).toBe(false)
    expect(left()).toBe(1)
    await code.arrive()
    expect(screen.queryByTestId('call-screen')).toBeNull()
    await waitFor(() => expect(kit.stopRingTalkService).toHaveBeenCalledTimes(1))
    cleanup()
    await act(async () => undefined)
    expect(kit.stopRingTalkService).toHaveBeenCalledTimes(1)
    expect(kit.endRingCall).not.toHaveBeenCalled()
    expect(replies()).toEqual(['decline'])
    expect(replyToRing).toHaveBeenCalledWith('decline', { callId, serverId: 'server-1' }, expect.anything())
  })

  it('left (sign-out, server switch): the system call ends, and the hub knows this phone is out', async () => {
    loadsLater()
    const { callId, view } = await answer()
    view.unmount()
    await waitFor(() => expect(kit.endRingCall).toHaveBeenCalledWith(callId))
    expect(kit.endRingCall).toHaveBeenCalledTimes(1)
    expect(audioOwners.isBusy()).toBe(false)
    expect(ended().size).toBe(0)
    expect(replies()).toEqual(['decline'])
    // Whoever took the place away already chose where the app goes.
    expect(left()).toBe(0)
  })

  it('another call ending is not this one', async () => {
    loadsLater()
    await answer()
    systemEnds('somebody-else')
    expect(audioOwners.held()).toEqual(['call'])
    expect(left()).toBe(0)
  })
})

describe('an answered call whose screen does not load', () => {
  it('ends by itself with no press, the hub is not told "answer", and the page only closes', async () => {
    const code = loadsLater()
    const { callId } = await answer()
    await code.fail()
    await waitFor(() => expect(kit.endRingCall).toHaveBeenCalledWith(callId))
    expect(audioOwners.isBusy()).toBe(false)
    expect(replies()).toEqual(['decline'])
    expect(screen.getByText(/so the call was ended on this phone/)).toBeTruthy()
    // The system confirms the end it was asked for: the page stays to say why.
    systemEnds(callId)
    expect(left()).toBe(0)
    fireEvent.click(screen.getByTestId('call-close'))
    expect(left()).toBe(1)
    await act(async () => undefined)
    expect(kit.endRingCall).toHaveBeenCalledTimes(1)
    expect(kit.stopRingTalkService).toHaveBeenCalledTimes(1)
  })
})

describe('an answered call on its screen', () => {
  it('tells the hub "answer" once, when the screen is there, and "decline" once at the end', async () => {
    const code = loadsLater()
    const { callId, view } = await answer()
    await code.arrive()
    expect(screen.getByTestId('call-screen')).toBeTruthy()
    expect(replyToRing).toHaveBeenCalledWith('answer', { callId, serverId: 'server-1' }, expect.anything())
    view.unmount()
    await waitFor(() => expect(kit.endRingCall).toHaveBeenCalledWith(callId))
    expect(replies()).toEqual(['answer', 'decline'])
  })

  it('ended by the system: not ended again, at the end or on unmount', async () => {
    const code = loadsLater()
    const { callId, view } = await answer()
    await code.arrive()
    systemEnds(callId)
    expect(left()).toBe(1)
    view.unmount()
    await waitFor(() => expect(kit.stopRingTalkService).toHaveBeenCalledTimes(1))
    await act(async () => undefined)
    expect(kit.endRingCall).not.toHaveBeenCalled()
    expect(replies()).toEqual(['answer', 'decline'])
  })

  it('hung up on the screen: ended once and left once', async () => {
    contribute({ callScreen: ({ close }: CallScreenProps) => React.createElement('button', { 'data-testid': 'hang-up', onClick: () => close('hangup') }) })
    const { callId, view } = await answer()
    fireEvent.click(screen.getByTestId('hang-up'))
    await waitFor(() => expect(kit.endRingCall).toHaveBeenCalledWith(callId))
    systemEnds(callId)
    view.unmount()
    await act(async () => undefined)
    expect(kit.endRingCall).toHaveBeenCalledTimes(1)
    expect(left()).toBe(1)
  })

  it('a second ring answered on the same page is a call of its own', async () => {
    contribute({ callScreen: Screen })
    noteAnsweredCall('first', 'server-1')
    noteAnsweredCall('second', 'server-1')
    const Page = (): React.JSX.Element => {
      const [callId, setCallId] = React.useState('first')
      const next = React.createElement('button', { 'data-testid': 'second-ring', onClick: () => setCallId('second') })
      return React.createElement(React.Fragment, null, next, React.createElement(CallPlace, { deviceId: 7, callId }))
    }
    mountScreen(React.createElement(Page))
    await waitFor(() => expect(ended().size).toBe(1))
    fireEvent.click(screen.getByTestId('second-ring'))
    await waitFor(() => expect(kit.endRingCall).toHaveBeenCalledWith('first'))
    expect(replies()).toEqual(['answer', 'decline', 'answer'])
    expect(audioOwners.held()).toEqual(['call'])
    // The first call's end does not take the page away from the second.
    expect(left()).toBe(0)
    await waitFor(() => expect(ended().size).toBe(1))
    systemEnds('second')
    expect(left()).toBe(1)
    expect(kit.endRingCall).toHaveBeenCalledTimes(1)
  })
})

describe('the page opened by a link', () => {
  it('is not an answered call: no audio held, no reply', async () => {
    contribute({ callScreen: Screen })
    mountScreen(React.createElement(CallPlace, { deviceId: 7, callId: 'from-a-link' }))
    await act(async () => undefined)
    expect(audioOwners.isBusy()).toBe(false)
    cleanup()
    expect(replyToRing).not.toHaveBeenCalled()
  })
})

describe('the talk service of Android', () => {
  beforeEach(() => { vi.spyOn(Platform, 'OS', 'get').mockReturnValue('android') })

  it('never starts for a call that was only opened by a link', async () => {
    contribute({ callScreen: Screen })
    mountScreen(React.createElement(CallPlace, { deviceId: 7, callId: 'from-a-link' }))
    await act(async () => undefined)
    expect(kit.startRingTalkService).not.toHaveBeenCalled()
  })

  it('starts with the call, once, and stops with it', async () => {
    const code = loadsLater()
    const { callId, view } = await answer()
    await code.arrive()
    expect(kit.startRingTalkService).toHaveBeenCalledTimes(1)
    expect(kit.startRingTalkService).toHaveBeenCalledWith(callId, 7, null)
    view.unmount()
    await waitFor(() => expect(kit.stopRingTalkService).toHaveBeenCalledTimes(1))
  })
})
