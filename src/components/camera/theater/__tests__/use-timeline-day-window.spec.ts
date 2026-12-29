/**
 * @vitest-environment jsdom
 *
 * The core's day window: the viewed day follows the active epoch, the lookback
 * grows one day per call up to the cap, and it adjusts only when the viewed
 * day SETTLES elsewhere — never mid-drag.
 */
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import type { PlaybackMachineMode } from '@dominevo/ui-library/playback'
import { shiftLocalDay } from '../../../../lib/local-day.js'
import { MAX_LOOKBACK_DAYS } from '../../../../timeline/lookback-walk.js'
import { useTimelineDayWindow } from '../core/use-timeline-day-window.js'

const NOW = new Date(2026, 5, 15, 12, 0, 0).getTime()
const DAY_FROM = (ms: number): number => new Date(new Date(ms).setHours(0, 0, 0, 0)).getTime()

interface Props {
  readonly mode: PlaybackMachineMode
  readonly activeEpoch: number | null
}

function mount(initial: Props, keepOnForward = false) {
  return renderHook(
    (p: Props) => useTimelineDayWindow({ ...p, nowMs: NOW, keepOnForward }),
    { initialProps: initial },
  )
}

describe('useTimelineDayWindow', () => {
  it('shows the calendar day of the active epoch, or now', () => {
    const live = mount({ mode: 'live', activeEpoch: null })
    expect(live.result.current.dayFrom).toBe(DAY_FROM(NOW))
    const past = shiftLocalDay(NOW, -3)
    const hist = mount({ mode: 'playback', activeEpoch: past })
    expect(hist.result.current.dayFrom).toBe(DAY_FROM(past))
    expect(hist.result.current.viewedEpoch).toBe(past)
  })

  it('extends the lookback one day per call, capped, and moves the list start', () => {
    const { result } = mount({ mode: 'live', activeEpoch: null })
    expect(result.current.lookbackDays).toBe(1)
    act(() => result.current.extendLookback())
    expect(result.current.lookbackDays).toBe(2)
    expect(result.current.timelineFromMs).toBe(shiftLocalDay(result.current.dayFrom, -1))
    for (let i = 0; i < 60; i++) act(() => result.current.extendLookback())
    expect(result.current.lookbackDays).toBe(MAX_LOOKBACK_DAYS)
  })

  it('keeps the loaded lookback when a settled day lands inside it', () => {
    const { result, rerender } = mount({ mode: 'playback', activeEpoch: NOW })
    for (let i = 0; i < 4; i++) act(() => result.current.extendLookback())
    expect(result.current.lookbackDays).toBe(5)
    // A tap on a card two days back, inside the loaded window.
    rerender({ mode: 'playback', activeEpoch: shiftLocalDay(NOW, -2) })
    expect(result.current.lookbackDays).toBeGreaterThanOrEqual(3)
  })

  it('does not touch the lookback while a drag is seeking across days', () => {
    const { result, rerender } = mount({ mode: 'playback', activeEpoch: NOW })
    for (let i = 0; i < 4; i++) act(() => result.current.extendLookback())
    rerender({ mode: 'seeking', activeEpoch: shiftLocalDay(NOW, -2) })
    expect(result.current.lookbackDays).toBe(5)
    rerender({ mode: 'seeking', activeEpoch: shiftLocalDay(NOW, -4) })
    expect(result.current.lookbackDays).toBe(5)
  })
})
