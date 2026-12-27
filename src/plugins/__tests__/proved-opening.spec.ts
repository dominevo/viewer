/**
 * @vitest-environment jsdom
 *
 * When an opening on a remembered place counts as one that worked (planning#1685).
 */
import { cleanup, renderHook } from '@testing-library/react'
import { AppState } from 'react-native'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { RESTORED_HEALTHY_AFTER_MS, useProvedOpening } from '../restore-guard.js'

const memory = { opening: vi.fn(), opened: vi.fn() }
let left: () => void = () => undefined

beforeEach(() => {
  vi.useFakeTimers()
  memory.opening.mockClear()
  memory.opened.mockClear()
  vi.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    left = () => listener('background')
    return { remove: () => undefined }
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('counts a restored one until it has held', () => {
  renderHook(() => useProvedOpening(memory, true))
  expect(memory.opening).toHaveBeenCalledTimes(1)
  expect(memory.opened).not.toHaveBeenCalled()
  vi.advanceTimersByTime(RESTORED_HEALTHY_AFTER_MS)
  expect(memory.opened).toHaveBeenCalledTimes(1)
})

it('a person who closes the app quickly does not count against the place', () => {
  renderHook(() => useProvedOpening(memory, true))
  left()
  expect(memory.opened).toHaveBeenCalledTimes(1)
})

it('an app opened by a link settles what an earlier opening left, without counting itself', () => {
  renderHook(() => useProvedOpening(memory, false))
  expect(memory.opening).not.toHaveBeenCalled()
  vi.advanceTimersByTime(RESTORED_HEALTHY_AFTER_MS)
  expect(memory.opened).toHaveBeenCalledTimes(1)
})
