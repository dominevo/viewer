/**
 * @vitest-environment jsdom
 *
 * planning#1466 — the walkie holds the app's audio from the floor request to its end, with no screen open.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import React from 'react'

import { audioOwners } from '../../audio/audio-owners.js'
import { walkiePhaseHoldsAudio } from '../intercom-model.js'
import { WalkieAudioClaim } from '../WalkieAudioClaim.js'

type Listener = (body: Readonly<Record<string, unknown>>) => void
const { listeners, native } = vi.hoisted(() => ({
  listeners: new Map<string, Set<(body: Readonly<Record<string, unknown>>) => void>>(),
  // The getter of this binary: a phase name, or `absent` for a binary built before it existed.
  native: { phase: null as string | null, absent: false },
}))

const { server } = vi.hoisted(() => ({ server: { current: { id: 'hub-a' } as { id: string } | null } }))
vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => ({ server: server.current }) }))

vi.mock('../intercom-native.js', () => ({
  loadIntercomPort: () =>
    Promise.resolve({
      onEvent: (event: string, listener: Listener) => {
        const set = listeners.get(event) ?? new Set<Listener>()
        set.add(listener)
        listeners.set(event, set)
        return () => set.delete(listener)
      },
      // The real port answers null without the getter; a missing function would be a different (worse) failure.
      currentPhase: () => (native.absent ? null : native.phase),
    }),
}))

const emit = (event: string, body: Readonly<Record<string, unknown>> = {}): void =>
  act(() => listeners.get(event)?.forEach((l) => l(body)))

afterEach(() => {
  native.phase = null
  native.absent = false
  server.current = { id: 'hub-a' }
  cleanup()
  listeners.clear()
})

describe('walkiePhaseHoldsAudio', () => {
  it('holds for the floor request, the open microphone, an incoming voice and the tail playing out', () => {
    expect(['requesting', 'talking', 'receiving'].every(walkiePhaseHoldsAudio)).toBe(true)
    expect(['idle', 'something-new', undefined, 3].some(walkiePhaseHoldsAudio)).toBe(false)
  })
})

describe('WalkieAudioClaim', () => {
  async function mount(): Promise<ReturnType<typeof render>> {
    const view = render(React.createElement(WalkieAudioClaim))
    await waitFor(() => expect(listeners.get('onWalkiePhase')?.size).toBe(1))
    return view
  }

  it('claims for a phase that was already running before the listener attached', async () => {
    native.phase = 'receiving'
    await mount()
    expect(audioOwners.held()).toEqual(['walkie'])
    emit('onWalkieEnded')
    expect(audioOwners.isBusy()).toBe(false)
  })

  it('does not claim for an idle current phase, or on a binary without the getter', async () => {
    native.phase = 'idle'
    const view = await mount()
    expect(audioOwners.isBusy()).toBe(false)
    view.unmount()
    native.phase = 'talking'
    native.absent = true
    await mount()
    expect(audioOwners.isBusy()).toBe(false)
  })

  it('claims while a phase holds audio and clears on the end event', async () => {
    await mount()
    emit('onWalkiePhase', { phase: 'receiving' })
    expect(audioOwners.held()).toEqual(['walkie'])
    emit('onWalkieEnded')
    expect(audioOwners.isBusy()).toBe(false)
  })

  it('keeps the claim through the tail of an ended listen, and clears on the idle that follows', async () => {
    await mount()
    emit('onWalkiePhase', { phase: 'receiving' })
    emit('onWalkiePhase', { phase: 'ended' })
    expect(audioOwners.isBusy()).toBe(true)
    emit('onWalkiePhase', { phase: 'idle' })
    expect(audioOwners.isBusy()).toBe(false)
  })

  it('lapses with the hub when its end never arrives', async () => {
    const view = await mount()
    emit('onWalkiePhase', { phase: 'receiving' })
    expect(audioOwners.isBusy()).toBe(true)
    server.current = { id: 'hub-b' }
    act(() => view.rerender(React.createElement(WalkieAudioClaim)))
    expect(audioOwners.isBusy()).toBe(false)
  })

  it('does not revive when the first hub comes back', async () => {
    const view = await mount()
    emit('onWalkiePhase', { phase: 'receiving' })
    server.current = { id: 'hub-b' }
    act(() => view.rerender(React.createElement(WalkieAudioClaim)))
    server.current = { id: 'hub-a' }
    act(() => view.rerender(React.createElement(WalkieAudioClaim)))
    expect(audioOwners.isBusy()).toBe(false)
  })

  it('lapses on sign-out', async () => {
    const view = await mount()
    emit('onWalkiePhase', { phase: 'talking' })
    server.current = null
    act(() => view.rerender(React.createElement(WalkieAudioClaim)))
    expect(audioOwners.isBusy()).toBe(false)
  })

  it('clears on an idle phase', async () => {
    await mount()
    emit('onWalkiePhase', { phase: 'talking' })
    emit('onWalkiePhase', { phase: 'idle' })
    expect(audioOwners.isBusy()).toBe(false)
  })

  it('releases on unmount and stops listening', async () => {
    const view = await mount()
    emit('onWalkiePhase', { phase: 'requesting' })
    view.unmount()
    expect(audioOwners.isBusy()).toBe(false)
    expect(listeners.get('onWalkiePhase')?.size).toBe(0)
  })
})
