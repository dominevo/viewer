/**
 * @vitest-environment jsdom
 *
 * An answered call with the hub's protocol chosen that native does not know (planning#1756): the live page carries it,
 * its sound and its own talk, and nothing is opened over WebRTC.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import React from 'react'

import { resetCallEnds } from '../call-over.js'
import '../../app/i18n.js'
import { audioOwners } from '../../audio/audio-owners.js'
import { CallScreen } from '../../screens/CallScreen.js'
import { contribute } from '../../shell/contributions.js'
import { mountScreen } from '../../testing/mount.js'
import { noteAnsweredCall } from '../answered-ring.js'
import { CallPlace } from '../CallPlace.js'

const { replyToRing, ownTalk, pageTalk, pageToggle, liveViews, pinned, session, kit } = vi.hoisted(() => {
  const pageToggle = vi.fn()
  return {
    replyToRing: vi.fn(() => Promise.resolve(true)),
    ownTalk: vi.fn(),
    pageToggle,
    pageTalk: vi.fn((_deviceId: number, _audio: { prepare(): Promise<void>; done(): void } | null) => ({
      isThere: true,
      controller: { talking: false, busy: false, error: null, toggle: pageToggle },
    })),
    liveViews: vi.fn<(props: Record<string, unknown>) => void>(),
    pinned: vi.fn<(isPinned: boolean) => void>(),
    session: { configureForIntercom: vi.fn(() => Promise.resolve()), configureForPlayback: vi.fn(() => Promise.resolve()) },
    kit: {
      isRingAvailable: true,
      hasRingSound: true,
      onRingEvent: () => () => undefined,
      setRingMuted: vi.fn(() => Promise.resolve()),
      startRingTalkService: vi.fn(() => Promise.resolve()),
      stopRingTalkService: vi.fn(() => Promise.resolve()),
      endRingCall: vi.fn(() => Promise.resolve()),
    },
  }
})
vi.mock('dominevo-push-kit', () => kit)
vi.mock('../ring-reply.js', () => ({ replyToRing }))
vi.mock('../../audio/audio-session.js', () => session)
vi.mock('../../live/use-intercom.js', () => ({ useIntercom: ownTalk }))
vi.mock('../../live/use-page-intercom.js', () => ({ usePageIntercom: pageTalk }))
vi.mock('../../live/LiveView.js', async () => {
  const react = await import('react')
  const { PinnedHubProtocol: Pinned } = await import('../../live/pinned-hub-protocol.js')
  return {
    LiveView: (props: Record<string, unknown>) => {
      liveViews(props)
      pinned(react.useContext(Pinned))
      return null
    },
  }
})
vi.mock('../../data/use-cameras.js', async (original) => ({
  ...(await original<typeof import('../../data/use-cameras.js')>()),
  useCameras: () => ({ data: [{ id: 7, name: 'Door', features: ['two-way-audio'] }] }),
}))
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

contribute({ callScreen: CallScreen })

async function open(callId: string) {
  noteAnsweredCall(callId, null, 'page')
  const view = mountScreen(React.createElement(CallPlace, { deviceId: 7, callId }))
  await act(async () => undefined)
  return view
}

beforeEach(() => {
  resetCallEnds()
  vi.clearAllMocks()
})
afterEach(() => cleanup())

describe('a call the live page carries', () => {
  it("has the page's sound on the hub's protocol, holds the audio as a call, and counts as answered", async () => {
    await open('page-1')
    expect(liveViews.mock.calls.at(-1)?.[0]).toMatchObject({ muted: false, isTile: false })
    expect(pinned).toHaveBeenLastCalledWith(true)
    expect(audioOwners.held()).toEqual(['call'])
    expect(ownTalk).not.toHaveBeenCalled()
    expect(replyToRing).toHaveBeenCalledWith('answer', { callId: 'page-1', serverId: null }, expect.anything())
    expect(screen.queryByText('Update the app to hear this call.')).toBeNull()
  })

  it("leaves the microphone closed until the button, which talks through the page", async () => {
    await open('page-2')
    expect(pageToggle).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('call-mic'))
    expect(pageToggle).toHaveBeenCalledTimes(1)
  })

  it('takes the sound session for a talk and never gives it back under the live call, only when the call is over', async () => {
    const view = await open('page-3')
    const audio = pageTalk.mock.calls.at(-1)?.[1]
    await audio?.prepare()
    audio?.done()
    expect(session.configureForIntercom).toHaveBeenCalledTimes(1)
    expect(session.configureForPlayback).not.toHaveBeenCalled()
    view.unmount()
    expect(session.configureForPlayback).toHaveBeenCalledTimes(1)
  })
})
