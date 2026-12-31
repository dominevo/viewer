/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import type { LayoutChangeEvent } from 'react-native'

const info = vi.hoisted(() => vi.fn())
vi.mock('../../../lib/logger.js', () => ({ log: { info, warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

import { BOX_LAYOUT_SETTLE_MS, useBoxLayoutLog } from '../use-box-layout-log.js'

const layout = (width: number, height: number): LayoutChangeEvent =>
  ({ nativeEvent: { layout: { x: 0, y: 0, width, height } } }) as LayoutChangeEvent

const settle = (): void => {
  act(() => {
    vi.advanceTimersByTime(BOX_LAYOUT_SETTLE_MS)
  })
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  info.mockClear()
})

describe('the picture box own size in the rotation trail (planning#1787)', () => {
  const mount = () =>
    renderHook(({ w, h }) => useBoxLayoutLog(7, w, h), { initialProps: { w: 430, h: 932 } })

  it('logs the settled size once, not every frame of a growing pinch', () => {
    const { result } = mount()
    result.current(layout(430, 242))
    result.current(layout(430, 300))
    result.current(layout(430, 466))
    settle()
    expect(info.mock.calls).toEqual([
      ['live:rotation', 'box layout applied', { tags: { deviceId: 7 }, w: 430, h: 466 }],
    ])
  })

  it('says nothing more for the same window: once per rotation', () => {
    const { result } = mount()
    result.current(layout(430, 242))
    settle()
    result.current(layout(430, 400))
    settle()
    expect(info).toHaveBeenCalledTimes(1)
  })

  it('logs again after a turn, and a box that kept the old height shows', () => {
    const { result, rerender } = mount()
    result.current(layout(430, 242))
    settle()
    rerender({ w: 932, h: 430 })
    result.current(layout(932, 242))
    settle()
    expect(info.mock.calls[1]?.[2]).toEqual({ tags: { deviceId: 7 }, w: 932, h: 242 })
  })

  it('stays quiet when the size did not change', () => {
    const { result, rerender } = mount()
    result.current(layout(430, 242))
    settle()
    rerender({ w: 932, h: 430 })
    rerender({ w: 430, h: 932 })
    result.current(layout(430, 242))
    settle()
    expect(info).toHaveBeenCalledTimes(1)
  })
})
