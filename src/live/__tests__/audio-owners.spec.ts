/**
 * @vitest-environment jsdom
 *
 * planning#1466 — the audio-owners registry and the hook every claim point uses.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'

import { audioOwners, createAudioOwners } from '../audio-owners.js'
import { useAudioClaim } from '../use-audio-claim.js'

afterEach(cleanup)

describe('createAudioOwners', () => {
  it('is idle until something claims', () => {
    const owners = createAudioOwners()
    expect(owners.isBusy()).toBe(false)
    expect(owners.held()).toEqual([])
  })

  it('stays busy while one of two claims is held', () => {
    const owners = createAudioOwners()
    const releaseLive = owners.claim('live')
    const releaseCall = owners.claim('call')
    releaseLive()
    expect(owners.isBusy()).toBe(true)
    expect(owners.held()).toEqual(['call'])
    releaseCall()
    expect(owners.isBusy()).toBe(false)
  })

  it('a second release of the same claim does not free another holder of the same kind', () => {
    const owners = createAudioOwners()
    const first = owners.claim('live')
    owners.claim('live')
    first()
    first()
    expect(owners.held()).toEqual(['live'])
    expect(owners.isBusy()).toBe(true)
  })

  it('tells subscribers about each change, and stops after unsubscribe', () => {
    const owners = createAudioOwners()
    const listener = vi.fn()
    const unsubscribe = owners.subscribe(listener)
    const release = owners.claim('walkie')
    release()
    release()
    expect(listener).toHaveBeenCalledTimes(2)
    unsubscribe()
    owners.claim('video')
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('hands out a copy of the held kinds', () => {
    const owners = createAudioOwners()
    owners.claim('grid')
    const seen = owners.held() as string[]
    seen.push('call')
    expect(owners.held()).toEqual(['grid'])
  })
})

describe('useAudioClaim', () => {
  it('claims while active and releases on unmount', () => {
    const { unmount } = renderHook(() => useAudioClaim('intercom', true))
    expect(audioOwners.held()).toEqual(['intercom'])
    unmount()
    expect(audioOwners.isBusy()).toBe(false)
  })

  it('releases when active turns false and claims again when it turns true', () => {
    const { rerender } = renderHook(({ on }) => useAudioClaim('video', on), { initialProps: { on: true } })
    expect(audioOwners.isBusy()).toBe(true)
    rerender({ on: false })
    expect(audioOwners.isBusy()).toBe(false)
    act(() => rerender({ on: true }))
    expect(audioOwners.held()).toEqual(['video'])
  })

  it('never claims while inactive', () => {
    renderHook(() => useAudioClaim('live', false))
    expect(audioOwners.isBusy()).toBe(false)
  })
})
