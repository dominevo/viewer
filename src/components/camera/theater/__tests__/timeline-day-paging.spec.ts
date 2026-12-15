/**
 * @vitest-environment jsdom
 *
 * The core `Timeline`'s day paging: `loadDay` is asked for the day just older than the axis once
 * the scroll comes within a viewport of the oldest end, once per day, never twice at once, and its
 * items join the axis. jsdom has no layout, so the body gets a fixed box through a stubbed
 * `offsetHeight` / `offsetWidth` + `ResizeObserver`, and the scroller is a probe that records what the
 * core hands it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { act, cleanup, render } from '@testing-library/react'

import { ThemeProvider } from '../../../../theme/theme-provider.js'
import '../../../../app/i18n.js'
import { dayBounds, shiftLocalDay } from '../../../../lib/local-day.js'
import { Timeline, type TimelineProps } from '../core/Timeline.js'
import { dayToLoad, mergePagedItems, nextDayStartMs } from '../core/timeline-day-paging.js'
import { epochToOffset } from '../timeline-geometry.js'
import { DEFAULT_ZOOM_INDEX } from '../mock-data.js'
import type { TimelineScrollerProps } from '../TimelineScroller.js'
import type { TimelineItem } from '../timeline-item.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

const seen: { props: TimelineScrollerProps | null } = { props: null }
vi.mock('../TimelineScroller.js', () => ({
  TimelineScroller: (props: TimelineScrollerProps) => {
    seen.props = props
    return null
  },
}))

const VIEWPORT = 600
const item = (id: string, atMs: number): TimelineItem => ({
  id, atMs, kind: 'person', deviceId: 0, caption: id, thumbnail: null, members: [],
})
const TODAY = dayBounds(new Date(2026, 11, 15, 12).getTime()).startMs
const YESTERDAY = shiftLocalDay(TODAY, -1)
const TWO_DAYS_AGO = shiftLocalDay(TODAY, -2)
const NOW = TODAY + 12 * 3_600_000
const WINDOW = { fromMs: TODAY, toMs: NOW }

const h = React.createElement
// A macrotask: react-native-web measures a laid-out view from a `setTimeout`.
const flush = (): Promise<void> => act(async () => { await new Promise((r) => setTimeout(r, 5)) })

beforeEach(() => {
  seen.props = null
  vi.stubGlobal('ResizeObserver', class {
    private readonly cb: (entries: unknown[]) => void
    constructor(cb: (entries: unknown[]) => void) { this.cb = cb }
    observe(target: Element): void { this.cb([{ target }]) }
    unobserve(): void {}
    disconnect(): void {}
  })
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(VIEWPORT)
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(400)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function mount(props: Partial<TimelineProps>) {
  return render(h(ThemeProvider, null, h(Timeline, { items: [item('a', NOW - 1_000)], window: WINDOW, ...props })))
}
function scroller(): TimelineScrollerProps {
  if (seen.props === null) throw new Error('the scroller was not mounted')
  return seen.props
}
function scrollTo(offsetY: number): void {
  act(() => {
    scroller().onScroll({ nativeEvent: { contentOffset: { x: 0, y: offsetY } } } as never)
  })
}
const AT_OLDEST = epochToOffset(TODAY, NOW, DEFAULT_ZOOM_INDEX)

describe('Timeline core: loadDay', () => {
  it('does not ask for a day while the oldest end is far away', async () => {
    const loadDay = vi.fn(async () => [])
    mount({ loadDay })
    await flush()
    scrollTo(0)
    expect(loadDay).not.toHaveBeenCalled()
  })

  it('asks once for the day before the window when the scroll reaches the oldest end, and adds its items', async () => {
    const loadDay = vi.fn(async (_day: number) => [item('y1', YESTERDAY + 3_600_000)])
    mount({ loadDay })
    await flush()
    scrollTo(AT_OLDEST)
    scrollTo(AT_OLDEST)
    await flush()
    expect(loadDay).toHaveBeenCalledTimes(1)
    expect(loadDay).toHaveBeenCalledWith(YESTERDAY)
    expect(scroller().clusters.map((c) => c.id).sort()).toEqual(['a', 'y1'])
    expect(scroller().dayWindow.from).toBe(YESTERDAY)
  })

  it('asks for the next older day only after the first landed, never the same day twice', async () => {
    const loadDay = vi.fn(async (_day: number) => [])
    mount({ loadDay })
    await flush()
    scrollTo(AT_OLDEST)
    scrollTo(AT_OLDEST)
    expect(loadDay).toHaveBeenCalledTimes(1)
    await flush()
    scrollTo(epochToOffset(YESTERDAY, NOW, DEFAULT_ZOOM_INDEX))
    await flush()
    expect(loadDay.mock.calls.map((c) => c[0])).toEqual([YESTERDAY, TWO_DAYS_AGO])
  })

  it('reports a rejected day and does not retry it', async () => {
    const onLoadDayError = vi.fn()
    const loadDay = vi.fn(async (_day: number): Promise<readonly TimelineItem[]> => { throw new Error('down') })
    mount({ loadDay, onLoadDayError })
    await flush()
    scrollTo(AT_OLDEST)
    await flush()
    scrollTo(AT_OLDEST)
    await flush()
    expect(loadDay).toHaveBeenCalledTimes(1)
    expect(onLoadDayError).toHaveBeenCalledWith(YESTERDAY, expect.any(Error))
  })

  it('without loadDay nothing is asked and the axis stays on the given window (old props)', async () => {
    mount({})
    await flush()
    scrollTo(AT_OLDEST)
    expect(scroller().dayWindow).toEqual({ from: TODAY, to: NOW })
    expect(scroller().clusters.map((c) => c.id)).toEqual(['a'])
  })

  it('clusters items the paged day brought next to the first page (merge)', async () => {
    const loadDay = vi.fn(async (_day: number) => [item('y1', TODAY - 1_000), item('y2', TODAY - 3_000)])
    mount({ loadDay, merge: true })
    await flush()
    scrollTo(AT_OLDEST)
    await flush()
    expect(scroller().clusters).toHaveLength(2)
    expect(scroller().clusters.find((c) => c.events.length === 2)).toBeDefined()
  })
})

describe('timeline-day-paging (pure)', () => {
  it('names the day before a midnight edge, and the edge\'s own day for a mid-day edge', () => {
    expect(nextDayStartMs(TODAY)).toBe(YESTERDAY)
    expect(nextDayStartMs(TODAY + 3_600_000)).toBe(TODAY)
  })
  it('stops at the 30-day cap', () => {
    expect(dayToLoad({ offsetY: 1e9, viewportHeightPx: VIEWPORT, topMs: NOW, zoomIndex: DEFAULT_ZOOM_INDEX, oldestEdgeMs: TODAY, pagedDays: 30 })).toBeNull()
  })
  it('merges by id, the consumer\'s own first', () => {
    const own = [item('a', 1)]
    const merged = mergePagedItems(own, new Map([[0, [item('a', 2), item('b', 3)]]]))
    expect(merged.map((i) => [i.id, i.atMs])).toEqual([['a', 1], ['b', 3]])
  })
})
