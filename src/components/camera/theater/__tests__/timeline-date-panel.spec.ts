/**
 * @vitest-environment jsdom
 *
 * The camera's date panel MOUNTED over the footage read it asks (planning#965): a read that is
 * loading, failed or partial says so and never draws a month that looks empty; the strip reaches
 * further back a year at a time, only from its oldest month and only while the hub has more; and
 * a day older than the loaded range asks for its own year up front.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../../../testing/mount.js'
import { TimelineDatePanel, RECORDING_DAYS_PARTIAL_TEST_ID } from '../TimelineDatePanel.js'
import { rangeStartMs } from '../timeline-date-range.js'

vi.mock('../../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../../testing/connection-stub.js')).connectionStubModule(),
)

interface DaysAnswer {
  data?: { days: ReadonlySet<number>; unknownIds: readonly number[]; overflowIds: readonly number[]; verdict: string }
  isError: boolean
  isFetching: boolean
}
const asked: { from: number; to: number }[] = []
const answers = new Map<string, DaysAnswer>()
let answerVersion = 0
let answerFor: (from: number) => DaysAnswer = () => ({ isError: false, isFetching: true })

vi.mock('../../../../data/use-recording.js', () => ({
  useDaysWithRecordings: (_scope: unknown, from: number, to: number): DaysAnswer => {
    asked.push({ from, to })
    // A query's result is referentially stable between renders; so is this one.
    const key = `${from}:${answerVersion}`
    let answer = answers.get(key)
    if (answer === undefined) {
      answer = answerFor(from)
      answers.set(key, answer)
    }
    return answer
  },
  useRecordingAvailability: () => ({ data: undefined }),
}))

// Tuesday 2026-12-08 14:32 local.
const NOW = new Date(2026, 11, 8, 14, 32).getTime()
const TODAY = new Date(2026, 11, 8).getTime()
const DAY = (y: number, m: number, d: number): number => new Date(y, m, d).getTime()

const ready = (days: readonly number[], unknownIds: readonly number[] = []): DaysAnswer => ({
  data: { days: new Set(days), unknownIds, overflowIds: [], verdict: 'complete' },
  isError: false,
  isFetching: false,
})

function mount(selectedDayMs = TODAY): void {
  mountScreen(
    React.createElement(TimelineDatePanel, {
      scope: 1,
      selectedDayMs,
      referenceMs: NOW,
      nowMs: NOW,
      onCommit: () => undefined,
      onClose: () => undefined,
    }),
  )
}

const byId = (id: string): HTMLElement | null => document.querySelector(`[data-testid="${id}"]`)
const months = (): HTMLElement[] =>
  [...document.querySelectorAll<HTMLElement>('[role="radio"]')].filter((el) => /\d{4}$/.test(el.getAttribute('aria-label') ?? ''))
const dimmed = (): number => months().filter((el) => el.getAttribute('aria-disabled') === 'true').length

/** Scroll the month strip to its far end (the strip reports it through `onScroll`). */
async function scrollMonthsToEnd(): Promise<void> {
  // The strip's `scrollEventThrottle` drops a scroll that follows another within 64 ms.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 80))
  })
  const strip = byId('datetime-month-strip')
  if (strip === null) throw new Error('no month strip')
  const scroller = (strip.querySelector('div') ?? strip) as HTMLElement
  for (const el of [strip, scroller]) {
    Object.defineProperty(el, 'scrollLeft', { configurable: true, value: 1000 })
    Object.defineProperty(el, 'scrollWidth', { configurable: true, value: 1100 })
    Object.defineProperty(el, 'clientWidth', { configurable: true, value: 100 })
    Object.defineProperty(el, 'offsetWidth', { configurable: true, value: 100 })
  }
  act(() => {
    fireEvent.scroll(strip)
    fireEvent.scroll(scroller)
  })
}

beforeEach(() => {
  asked.length = 0
  answers.clear()
})
afterEach(async () => {
  cleanup()
  // react-native-web reports scroll END from a 100 ms timer that unmounting does not
  // clear: let it run while the DOM still exists, or it fires after the environment
  // is torn down and throws `window is not defined`.
  await new Promise((r) => setTimeout(r, 150))
})

describe('a read that has not answered', () => {
  it('loading: the spinner shows, no month is dimmed, nothing is said to have failed', () => {
    answerFor = () => ({ isError: false, isFetching: true })
    mount()
    expect(byId('datetime-loading')).not.toBeNull()
    expect(dimmed()).toBe(0)
    expect(document.body.textContent).not.toContain("Couldn't read")
  })

  it('failed: says it could not read, draws no dot and dims no month', () => {
    answerFor = () => ({ isError: true, isFetching: false })
    mount()
    expect(document.body.textContent).toContain("Couldn't read which days have recordings.")
    expect(byId('datetime-loading')).toBeNull()
    expect(byId(RECORDING_DAYS_PARTIAL_TEST_ID)).toBeNull()
    expect(dimmed()).toBe(0)
  })

  it('partial: the dots that answered stay, and the panel says the read is incomplete', () => {
    answerFor = () => ready([TODAY], [2])
    mount()
    expect(byId(RECORDING_DAYS_PARTIAL_TEST_ID)).not.toBeNull()
    expect(document.body.textContent).not.toContain("Couldn't read")
    expect(byId('datetime-loading')).toBeNull()
    // The months with no answered footage ARE dimmed: the answer is real, if incomplete.
    expect(dimmed()).toBeGreaterThan(0)
  })

  it('ready: months without footage are dimmed and disabled, the month with footage is not', () => {
    answerFor = () => ready([TODAY])
    mount()
    expect(byId(RECORDING_DAYS_PARTIAL_TEST_ID)).toBeNull()
    const all = months()
    expect(all).toHaveLength(13)
    expect(dimmed()).toBe(12)
    expect(all[0]?.getAttribute('aria-disabled')).not.toBe('true')
  })
})

describe('reaching further back', () => {
  it('reads one year first, and a year further each time the strip is scrolled to its oldest month', async () => {
    answerFor = (from) =>
      from <= rangeStartMs(TODAY, 24) ? ready([TODAY, DAY(2024, 6, 3)]) : ready([TODAY, DAY(2026, 5, 3)])
    mount()
    expect(asked.at(-1)?.from).toBe(rangeStartMs(TODAY, 12))
    expect(months()).toHaveLength(13)

    await scrollMonthsToEnd()
    await act(async () => undefined)
    expect(asked.at(-1)?.from).toBe(rangeStartMs(TODAY, 24))
    expect(months()).toHaveLength(25)
    // The extension is another read of the NEXT year, to the same edge.
    expect(asked.at(-1)?.to).toBe(asked[0]?.to)
  })

  it('stops when the next year held nothing: the hub has no more', async () => {
    answerFor = () => ready([TODAY, DAY(2026, 5, 3)])
    mount()
    await scrollMonthsToEnd()
    await act(async () => undefined)
    expect(asked.at(-1)?.from).toBe(rangeStartMs(TODAY, 24))
    const reads = asked.length
    await scrollMonthsToEnd()
    await act(async () => undefined)
    expect(asked.slice(reads).every((a) => a.from === rangeStartMs(TODAY, 24))).toBe(true)
  })

  it('does not ask while the previous extension is still unanswered', async () => {
    answerFor = (from) =>
      from <= rangeStartMs(TODAY, 24) ? { isError: false, isFetching: true } : ready([TODAY, DAY(2025, 0, 5)])
    mount()
    await scrollMonthsToEnd()
    await act(async () => undefined)
    await scrollMonthsToEnd()
    await act(async () => undefined)
    expect(Math.min(...asked.map((a) => a.from))).toBe(rangeStartMs(TODAY, 24))
  })

  it('a day older than the loaded range (?at=) asks for its own year up front, not dimmed', () => {
    const old = DAY(2025, 0, 20) // 11 months back is inside; January 2025 is 23 months back.
    answerFor = () => ready([TODAY, old])
    mount(old)
    expect(asked[0]?.from).toBe(rangeStartMs(TODAY, 24))
    const jan = months().find((el) => (el.getAttribute('aria-label') ?? '').includes('2025') && /gen|jan/i.test(el.getAttribute('aria-label') ?? ''))
    expect(jan, 'the month of the day').toBeDefined()
    expect(jan?.getAttribute('aria-disabled')).not.toBe('true')
  })
})
