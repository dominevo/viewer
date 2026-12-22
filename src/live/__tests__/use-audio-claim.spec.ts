/**
 * @vitest-environment jsdom
 *
 * planning#1466 — the early claim of `useAudioClaim`: held at once, handed to the effect's claim with no gap, and
 * released exactly once when the caller drops it or leaves.
 */
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { audioOwners } from '../audio-owners.js'
import { useAudioClaim } from '../use-audio-claim.js'

afterEach(cleanup)

describe('useAudioClaim early claim', () => {
  it('take holds the claim before any effect, and twice still holds one', () => {
    const { result } = renderHook(() => useAudioClaim('intercom', false))
    act(() => {
      result.current.take()
      result.current.take()
    })
    expect(audioOwners.held()).toEqual(['intercom'])
    act(() => result.current.drop())
    expect(audioOwners.held()).toEqual([])
    act(() => result.current.drop())
    expect(audioOwners.held()).toEqual([])
  })

  it('is released on unmount when active never became true', () => {
    const { result, unmount } = renderHook(() => useAudioClaim('intercom', false))
    act(() => result.current.take())
    unmount()
    expect(audioOwners.held()).toEqual([])
  })

  it('hands over to the effect claim without the registry ever being empty', () => {
    const { result, rerender, unmount } = renderHook(({ active }) => useAudioClaim('intercom', active), {
      initialProps: { active: false },
    })
    act(() => result.current.take())
    const sizes: number[] = []
    const off = audioOwners.subscribe(() => sizes.push(audioOwners.held().length))
    rerender({ active: true })
    expect(audioOwners.held()).toEqual(['intercom'])
    expect(sizes.includes(0)).toBe(false)
    rerender({ active: false })
    expect(audioOwners.held()).toEqual([])
    off()
    unmount()
  })
})
