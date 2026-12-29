/**
 * @vitest-environment jsdom
 *
 * planning#1466 — an answered call holds the app's audio until the screen goes, once, claimed
 * by the place that draws the screen; a screen opened by hand is not a call.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, waitFor } from '@testing-library/react'
import React from 'react'

import '../../app/i18n.js'
import { mountScreen } from '../../testing/mount.js'
import { audioOwners } from '../../audio/audio-owners.js'
import { noteAnsweredCall } from '../../call/answered-ring.js'
import { CallPlace } from '../../call/CallPlace.js'
import { contribute } from '../../shell/contributions.js'
import { CallScreen } from '../CallScreen.js'

type RingListener = (body: Readonly<Record<string, unknown>>) => void
const { ring } = vi.hoisted(() => ({ ring: { listeners: new Map<string, RingListener>() } }))
vi.mock('dominevo-push-kit', () => ({
  isRingAvailable: true,
  onRingEvent: (event: string, listener: RingListener) => {
    ring.listeners.set(event, listener)
    return () => ring.listeners.delete(event)
  },
  stopRingTalkService: () => Promise.resolve(),
  startRingTalkService: () => Promise.resolve(),
  endRingCall: () => Promise.resolve(),
  setRingMuted: () => Promise.resolve(),
}))

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

contribute({ callScreen: CallScreen })

afterEach(() => {
  cleanup()
  ring.listeners.clear()
})

describe('the call screen in its place: the audio claim', () => {
  it('holds a call claim from the answer until the screen unmounts', () => {
    noteAnsweredCall('call-1')
    const view = mountScreen(React.createElement(CallPlace, { deviceId: 101, callId: 'call-1' }))
    expect(audioOwners.held()).toEqual(['live', 'call'])
    view.unmount()
    expect(audioOwners.isBusy()).toBe(false)
  })

  it('holds no call claim for a screen that is not an answered call', () => {
    mountScreen(React.createElement(CallPlace, { deviceId: 101 }))
    expect(audioOwners.held()).not.toContain('call')
  })

  it.each([['declined'], ['hangup']])(
    'releases when the system ends the call (%s), while the screen is still on its way out',
    async (cause) => {
      noteAnsweredCall('call-2')
      mountScreen(React.createElement(CallPlace, { deviceId: 101, callId: 'call-2' }))
      await waitFor(() => expect(ring.listeners.has('onRingEnded')).toBe(true))
      expect(audioOwners.held()).toContain('call')
      act(() => ring.listeners.get('onRingEnded')?.({ callId: 'call-2', cause }))
      expect(audioOwners.held()).not.toContain('call')
    },
  )
})
