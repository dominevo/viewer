// @vitest-environment jsdom
/**
 * The clock on the playhead (planning#1722): drawn in the hour column only while a hand drags the list, in place of the
 * dot, with the hour label under it hidden. A move of the hand renders the clock alone,
 * never the list.
 */
import { createElement, Profiler, type ReactElement } from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import '../../../../app/i18n.js'
import { CAMERA_CARD_PARTS } from '../camera-card-parts.js'
import { ThemeProvider } from '../../../../theme/theme-provider.js'
import { SPACING } from '../../../../theme/tokens.js'
import { TICK_LABEL_WIDTH } from '../../../../timeline/timeline-lanes-layout.js'
import { TimelineCursorLine, CURSOR_LINE_TEST_ID, CURSOR_ORIGIN_DOT_TEST_ID } from '../TimelineCursorLayers.js'
import { TimelineDragClock, DRAG_CLOCK_TEST_ID } from '../TimelineDragClock.js'
import { TimelineScroller } from '../../../../timeline/TimelineScroller.js'
import { EPOCH_CURSOR } from '../timeline-cursor.js'
import { createDragClock, dragClockFormat, dragClockLabel, DRAG_CLOCK_LEFT_PX, DRAG_CLOCK_WIDTH_PX, type DragClock } from '../../../../timeline/timeline-drag-clock.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

afterEach(cleanup)

const TOP_MS = new Date(2026, 11, 29, 20, 0, 0).getTime()
const at = (h: number, m: number, s: number): number => new Date(2026, 11, 29, h, m, s).getTime()
const SPACER_PX = 60

const themed = (node: ReactElement): ReactElement => createElement(ThemeProvider, null, node)

describe('what the clock says', () => {
  const says = (locale: string, ms: number): string => dragClockLabel(dragClockFormat(locale), ms / 1_000)

  it('is the time to the second, in the timezone and on the hour cycle of the hour labels', () => {
    expect(says('it', at(19, 24, 10))).toBe('19:24:10')
    expect(says('en-GB', at(0, 0, 5))).toBe('00:00:05')
    expect(says('en-US', at(19, 24, 10))).toBe('07:24:10')
    expect(says('en-US', at(0, 0, 5))).toBe('12:00:05')
  })

  it('leaves the half of the day to the label beside it, on whichever side the language puts it', () => {
    for (const locale of ['en-US', 'zh-TW', 'ko', 'hi']) expect(says(locale, at(19, 24, 10))).toBe('07:24:10')
  })

  it('builds no formatter while the time runs', () => {
    const clock = createDragClock()
    const view = render(themed(createElement(TimelineDragClock, { cursor: EPOCH_CURSOR, clock })))
    act(() => clock.show(at(19, 24, 10), 100))
    const built = vi.spyOn(Intl, 'DateTimeFormat')
    const localised = vi.spyOn(Date.prototype, 'toLocaleTimeString')
    for (let s = 11; s < 20; s += 1) act(() => clock.show(at(19, 24, s), 100 + s))
    expect(view.getByTestId(DRAG_CLOCK_TEST_ID).textContent).toMatch(/:24:19$/)
    expect(built).not.toHaveBeenCalled()
    expect(localised).not.toHaveBeenCalled()
    built.mockRestore()
    localised.mockRestore()
  })

  it('tells nobody of a move that changes neither the second nor the pixel', () => {
    const clock = createDragClock()
    const heard = vi.fn()
    clock.subscribe(heard)
    clock.show(at(19, 24, 10), 100)
    clock.show(at(19, 24, 10) + 400, 100)
    expect(heard).toHaveBeenCalledTimes(1)
    clock.hide()
    clock.hide()
    expect(heard).toHaveBeenCalledTimes(2)
  })
})

describe('where the clock is', () => {
  it('ends where the event cards may start', () => {
    expect(DRAG_CLOCK_LEFT_PX + DRAG_CLOCK_WIDTH_PX).toBeLessThanOrEqual(SPACING.md + TICK_LABEL_WIDTH + SPACING.sm)
  })

  it('takes the place of the dot for the time of the drag, and leaves the line', () => {
    const clock = createDragClock()
    const view = render(themed(createElement('div', null,
      createElement(TimelineCursorLine, { cursor: EPOCH_CURSOR, dragClock: clock }),
      createElement(TimelineDragClock, { cursor: EPOCH_CURSOR, clock }),
    )))
    expect(view.queryByTestId(DRAG_CLOCK_TEST_ID)).toBeNull()
    expect(view.queryByTestId(CURSOR_ORIGIN_DOT_TEST_ID)).not.toBeNull()
    act(() => clock.show(at(19, 24, 10), 100))
    expect(view.getByTestId(DRAG_CLOCK_TEST_ID).textContent).toMatch(/^(19|07):24:10$/)
    expect(view.queryByTestId(CURSOR_ORIGIN_DOT_TEST_ID)).toBeNull()
    expect(view.queryByTestId(CURSOR_LINE_TEST_ID)).not.toBeNull()
    act(() => clock.hide())
    expect(view.queryByTestId(DRAG_CLOCK_TEST_ID)).toBeNull()
    expect(view.queryByTestId(CURSOR_ORIGIN_DOT_TEST_ID)).not.toBeNull()
  })
})

describe('the hour labels while the clock is up', () => {
  function mountScroller(clock: DragClock): { readonly labels: () => readonly string[]; readonly renders: () => number; readonly labelStyles: () => readonly CSSStyleDeclaration[] } {
    const onRender = vi.fn()
    const view = render(themed(createElement(Profiler, { id: 'list', onRender },
      createElement(TimelineScroller, {
        ...CAMERA_CARD_PARTS,
        topMs: TOP_MS,
        zoomIndex: 5,
        dayWindow: { from: TOP_MS - 86_400_000, to: TOP_MS },
        clusters: [],
        activity: { recording: [], motion: [], audio: [] },
        showMotionLane: false,
        showAudioLane: false,
        cardWidth: 200,
        viewportHeight: 600,
        indicatorOffsetPx: SPACER_PX,
        isLive: false,
        onScroll: () => undefined,
        onClusterPress: () => undefined,
        dragClock: clock,
      }))))
    return {
      labels: () => [...view.container.querySelectorAll('*')]
        .filter((el) => el.childElementCount === 0 && /^\d\d:\d\d/.test(el.textContent ?? '') && getComputedStyle(el).opacity !== '0')
        .map((el) => el.textContent ?? ''),
      renders: () => onRender.mock.calls.length,
      labelStyles: () => [...view.container.querySelectorAll('*')]
        .filter((el) => el.childElementCount === 0 && /^\d\d:\d\d/.test(el.textContent ?? ''))
        .map((el) => getComputedStyle(el)),
    }
  }

  it('keeps every hour label on one line, however large the text', () => {
    const { labelStyles } = mountScroller(createDragClock())
    expect(labelStyles().length).toBeGreaterThan(5)
    for (const style of labelStyles()) expect(style.whiteSpace).toBe('nowrap')
  })

  it('hides the one under it, and brings it back', () => {
    const clock = createDragClock()
    const { labels } = mountScroller(clock)
    const all = labels()
    expect(all.length).toBeGreaterThan(5)
    // 68 px a minute: 136 px down is two minutes before the live edge.
    act(() => clock.show(TOP_MS - 120_000, 136))
    expect(all.filter((label) => !labels().includes(label))).toHaveLength(1)
    // Half a minute further no label is near the clock.
    act(() => clock.show(TOP_MS - 150_000, 170))
    expect(labels()).toEqual(all)
    act(() => clock.show(TOP_MS - 120_000, 136))
    act(() => clock.hide())
    expect(labels()).toEqual(all)
  })

  it('renders nothing of the list for a move that reaches no label', () => {
    const clock = createDragClock()
    const { renders } = mountScroller(clock)
    act(() => clock.show(TOP_MS - 150_000, 165))
    const before = renders()
    for (let px = 166; px < 176; px += 1) act(() => clock.show(TOP_MS - px * 882, px))
    expect(renders()).toBe(before)
  })
})
