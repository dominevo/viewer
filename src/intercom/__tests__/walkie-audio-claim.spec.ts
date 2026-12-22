/**
 * @vitest-environment jsdom
 *
 * planning#1466 — the walkie holds the app's audio from the floor request to its end, with no screen open.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import React from 'react'

import { audioOwners } from '../../live/audio-owners.js'
import { walkiePhaseHoldsAudio } from '../intercom-model.js'
import { WalkieAudioClaim } from '../WalkieAudioClaim.js'

type Listener = (body: Readonly<Record<string, unknown>>) => void
const { listeners } = vi.hoisted(() => ({ listeners: new Map<string, Set<(body: Readonly<Record<string, unknown>>) => void>>() }))

vi.mock('../intercom-native.js', () => ({
  loadIntercomPort: () =>
    Promise.resolve({
      onEvent: (event: string, listener: Listener) => {
        const set = listeners.get(event) ?? new Set<Listener>()
        set.add(listener)
        listeners.set(event, set)
        return () => set.delete(listener)
      },
    }),
}))

const emit = (event: string, body: Readonly<Record<string, unknown>> = {}): void =>
  act(() => listeners.get(event)?.forEach((l) => l(body)))

afterEach(() => {
  cleanup()
  listeners.clear()
})

describe('walkiePhaseHoldsAudio', () => {
  it('holds for the floor request, the open microphone and an incoming voice only', () => {
    expect(['requesting', 'talking', 'receiving'].every(walkiePhaseHoldsAudio)).toBe(true)
    expect(['idle', 'ended', 'something-new', undefined, 3].some(walkiePhaseHoldsAudio)).toBe(false)
  })
})

describe('WalkieAudioClaim', () => {
  async function mount(): Promise<ReturnType<typeof render>> {
    const view = render(React.createElement(WalkieAudioClaim))
    await waitFor(() => expect(listeners.get('onWalkiePhase')?.size).toBe(1))
    return view
  }

  it('claims while a phase holds audio and clears on the end event', async () => {
    await mount()
    emit('onWalkiePhase', { phase: 'receiving' })
    expect(audioOwners.held()).toEqual(['walkie'])
    emit('onWalkieEnded')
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
