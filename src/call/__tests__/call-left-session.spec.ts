/**
 * @vitest-environment jsdom
 *
 * An answered call belongs to the person and the server it was answered on: signing out, another person, a removed or
 * another server end it and close its microphone, whatever screen is shown (planning#1756).
 */
import { act, cleanup, render } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { audioOwners } from '../../audio/audio-owners.js'
import { noteAnsweredCall } from '../answered-ring.js'
import { holdAnsweredCall, resetCallEnds } from '../call-over.js'
import { CallRouting } from '../CallRouting.js'

const { kit, replyToRing, session } = vi.hoisted(() => ({
  replyToRing: vi.fn(() => Promise.resolve(true)),
  session: {
    loading: false,
    server: { id: 'one' },
    servers: [{ id: 'one' }, { id: 'two' }],
    token: 'session' as string | null,
    personEpoch: 1,
    switchServer: () => Promise.resolve({ status: 'switched' }),
  },
  kit: {
    isRingAvailable: true,
    onRingEvent: () => () => undefined,
    ringCallState: vi.fn(() => Promise.resolve(null)),
    consumeAnsweredRing: vi.fn(() => Promise.resolve(null)),
    stopRingTalkService: vi.fn(() => Promise.resolve()),
    endRingCall: vi.fn(() => Promise.resolve()),
  },
}))
vi.mock('dominevo-push-kit', () => kit)
vi.mock('expo-router', () => ({ router: { navigate: () => undefined }, useRootNavigationState: () => ({ key: 'root' }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => ({ ...session }) }))
vi.mock('../../components/ui/confirm.js', () => ({ useNotice: () => vi.fn() }))
vi.mock('../../apps/launch-acts.js', () => ({ noteLinkOpened: () => undefined }))
vi.mock('../../notifications/registration/runtime.js', () => ({
  useRegistrationStatus: () => 'not-registered',
  findServerForRelayHub: () => Promise.resolve(null),
  syncPushRegistration: () => Promise.resolve(),
  getBoundHubServerId: () => 'one',
}))
vi.mock('../live-protocol-mirror.js', () => ({ followLiveProtocol: () => () => undefined }))
vi.mock('../ring-reply.js', () => ({ replyToRing }))
vi.mock('../ring-reply-ports.js', () => ({ ringReplyPorts: () => ({}) }))

const START = { loading: false, server: { id: 'one' }, servers: [{ id: 'one' }, { id: 'two' }], token: 'session', personEpoch: 1 }

beforeEach(() => {
  resetCallEnds()
  vi.stubGlobal('__DEV__', false)
  vi.clearAllMocks()
  Object.assign(session, START)
})
afterEach(() => cleanup())

/** A call answered on server `one`, then the session turns into `next`. */
async function after(callId: string, next: Partial<typeof START> | { token: null }): Promise<void> {
  const view = render(React.createElement(CallRouting))
  noteAnsweredCall(callId, 'one', 'native', 7)
  holdAnsweredCall(callId, 7)
  Object.assign(session, next)
  view.rerender(React.createElement(CallRouting))
  await act(async () => undefined)
  await act(async () => undefined)
}

describe('an answered call and the session it was answered in', () => {
  it.each([
    ['signing out', { token: null }],
    ['another person', { personEpoch: 2 }],
    ['the server removed', { server: { id: 'two' }, servers: [{ id: 'two' }], personEpoch: 2 }],
    ['another server', { server: { id: 'two' }, personEpoch: 2 }],
  ])('ends on %s', async (_what, next) => {
    await after(`left-${_what}`, next)
    expect(kit.endRingCall).toHaveBeenCalledWith(`left-${_what}`)
    expect(replyToRing.mock.calls).toEqual([['decline', { callId: `left-${_what}`, serverId: 'one' }, expect.anything()]])
    expect(audioOwners.held()).toEqual([])
  })

  it('goes on while nothing of that changes', async () => {
    await after('stays', { servers: [{ id: 'one' }] })
    expect(kit.endRingCall).not.toHaveBeenCalled()
    expect(audioOwners.held()).toEqual(['call'])
  })

  it('a call opened by switching to its server is not ended by that switch', async () => {
    const view = render(React.createElement(CallRouting))
    noteAnsweredCall('arrives', 'two', 'native', 7)
    holdAnsweredCall('arrives', 7)
    Object.assign(session, { server: { id: 'two' }, personEpoch: 2 })
    view.rerender(React.createElement(CallRouting))
    await act(async () => undefined)
    expect(kit.endRingCall).not.toHaveBeenCalled()
    expect(audioOwners.held()).toEqual(['call'])
  })
})
