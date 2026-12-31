/**
 * @vitest-environment jsdom
 *
 * The shell's call routing starts a ring's pass itself: from the state native publishes while it rings, and from the
 * state it reads for an app opened by the answer (planning#1756).
 */
import { act, cleanup, render, waitFor } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { noteAnsweredCall } from '../answered-ring.js'
import { resetCallEnds } from '../call-over.js'
import type { CallPassAnswer } from '../call-pass.js'
import { CallRouting } from '../CallRouting.js'
import { attachRingPassConnection, resetRingPasses } from '../ring-pass.js'

type Body = Readonly<Record<string, unknown>>

const { askPass, listeners, kit, replyToRing } = vi.hoisted(() => {
  const listeners = new Map<string, (body: Body) => void>()
  const heard = new Map<string, ((body: Body) => void)[]>()
  return {
    listeners,
    replyToRing: vi.fn(() => Promise.resolve(true)),
    askPass: vi.fn<(input: { readonly callId: string }) => Promise<CallPassAnswer>>(),
    kit: {
      isRingAvailable: true,
      onRingEvent: (event: string, listener: (body: Body) => void) => {
        heard.set(event, [...(heard.get(event) ?? []), listener])
        listeners.set(event, (body) => {
          for (const one of heard.get(event) ?? []) one(body)
        })
        return () => {
          heard.set(event, (heard.get(event) ?? []).filter((one) => one !== listener))
        }
      },
      ringCallState: vi.fn<(callId: string) => Promise<Body | null>>(),
      consumeAnsweredRing: vi.fn<() => Promise<Body | null>>(),
      handRingPass: vi.fn(() => Promise.resolve(null)),
    },
  }
})
vi.mock('dominevo-push-kit', () => kit)
vi.mock('expo-router', () => ({ router: { navigate: () => undefined }, useRootNavigationState: () => ({ key: 'root' }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('../../app/ServerProvider.js', () => ({
  useServer: () => ({ loading: false, server: { id: 'srv' }, servers: [{ id: 'srv' }], switchServer: vi.fn() }),
}))
vi.mock('../../components/ui/confirm.js', () => ({ useNotice: () => vi.fn() }))
vi.mock('../../apps/launch-acts.js', () => ({ noteLinkOpened: () => undefined }))
vi.mock('../../notifications/registration/runtime.js', () => ({
  useRegistrationStatus: () => 'not-registered',
  findServerForRelayHub: () => Promise.resolve(null),
  syncPushRegistration: () => Promise.resolve(),
  getBoundHubServerId: () => 'srv',
}))
vi.mock('../live-protocol-mirror.js', () => ({ followLiveProtocol: () => () => undefined }))
vi.mock('../call-sound-at-answer.js', () => ({ callSoundAtAnswer: () => Promise.resolve('native') }))
vi.mock('../ring-reply.js', () => ({ replyToRing }))
vi.mock('../ring-reply-ports.js', () => ({ ringReplyPorts: () => ({}) }))
vi.mock('../call-pass-adapter.js', () => ({ callPassPort: { ask: askPass }, hubProofAt: () => Promise.resolve('no-key') }))

beforeEach(() => {
  resetCallEnds()
  vi.stubGlobal('__DEV__', false)
  vi.clearAllMocks()
  resetRingPasses()
  listeners.clear()
  askPass.mockResolvedValue({ status: 'refused', reason: 'unknown' })
  kit.ringCallState.mockResolvedValue(null)
  kit.consumeAnsweredRing.mockResolvedValue(null)
  attachRingPassConnection({ address: () => 'https://hub.example', person: () => 1 })
})
afterEach(() => cleanup())

const route = async (): Promise<void> => {
  render(React.createElement(CallRouting))
  await waitFor(() => expect(kit.consumeAnsweredRing).toHaveBeenCalled())
  await act(async () => undefined)
}

describe('the pass of a ring, from the call routing', () => {
  it('is asked for a call that rings, with no screen', async () => {
    await route()
    act(() => listeners.get('onRingCall')?.({ callId: 'rings', deviceId: 7, state: 'ringing', needsPass: true }))
    await waitFor(() => expect(askPass).toHaveBeenCalledWith({ callId: 'rings', serverId: null }))
  })

  it('is asked for a call answered before JS was up', async () => {
    kit.consumeAnsweredRing.mockResolvedValue({ callId: 'cold', deviceId: 7 })
    kit.ringCallState.mockResolvedValue({ callId: 'cold', deviceId: 7, state: 'connecting', needsPass: true })
    await route()
    await waitFor(() => expect(askPass).toHaveBeenCalledTimes(1))
    expect(askPass.mock.calls[0]?.[0].callId).toBe('cold')
  })
})

describe('the hang-up of a ring, from the call routing', () => {
  it('reaches the hub once for an answered call ended on the system screen', async () => {
    noteAnsweredCall('sys', 'srv', 'native')
    await route()
    await act(async () => listeners.get('onRingEnded')?.({ callId: 'sys', deviceId: 7, cause: 'declined' }))
    expect(replyToRing.mock.calls).toEqual([['decline', { callId: 'sys', serverId: 'srv' }, expect.anything()]])
  })
})
