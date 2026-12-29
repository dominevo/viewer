// @vitest-environment jsdom
/**
 * The mouse on the timeline, from the button to the ONE seek (planning#1722): the real `TimelineScroller` and the real
 * scrub hook on react-native-web's own ScrollView. jsdom lays nothing out, so the box's height is given and a written
 * `scrollTop` fires the `scroll` event a browser would.
 */
import { createElement, type FunctionComponent, useRef } from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../../../../app/i18n.js'
import { setTestPlatform } from '../../../../testing/platform-control.js'
import { ThemeProvider } from '../../../../theme/theme-provider.js'
import { glideStep, releaseSpeed } from '../../../../lib/mouse-drag-scroll.js'
import { TimelineKeyControl, TIMELINE_KEY_CONTROL_TEST_ID } from '../TimelineKeyControl.js'
import { TimelineScroller } from '../TimelineScroller.js'
import { msPerPixel } from '../timeline-geometry.js'
import { useTimelineScrub } from '../use-timeline-scrub.js'
import { STILL_WHEEL, turnWheelEvent, type WheelRoll } from '../wheel-roll.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

const TOP_MS = Date.UTC(2026, 11, 29, 12, 0, 0)
const OLDEST_MS = TOP_MS - 24 * 3_600_000
const CLOSEST = 5

interface Calls {
  readonly commits: number[]
  readonly moves: number[]
  live: number
}

interface Mounted {
  readonly box: HTMLElement
  readonly slider: HTMLElement
  readonly calls: Calls
}

const NO_ACTIVITY = { recording: [], motion: [], audio: [] }

function mount(positionMs: number | null, options: { readonly steps?: boolean; readonly zoomIndex?: number } = {}): Mounted {
  const calls: Calls = { commits: [], moves: [], live: 0 }
  const zoomIndex = options.zoomIndex ?? CLOSEST
  const Probe: FunctionComponent = () => {
    const scrub = useTimelineScrub({
      deviceId: 1,
      topMs: TOP_MS,
      zoomIndex,
      isLive: positionMs === null,
      selectionArmed: false,
      indicatorPx: 60,
      viewportHeight: 600,
      timelineFromMs: OLDEST_MS,
      lookbackDays: 1,
      maxLookbackDays: 30,
      positionMs,
      onScrubBegin: () => undefined,
      onScrubMove: (epoch) => calls.moves.push(epoch),
      onScrubCommit: (epoch) => calls.commits.push(epoch),
      onGoLive: () => { calls.live += 1 },
      onScrollOffset: () => undefined,
      onExtendLookback: () => undefined,
    })
    const rollRef = useRef<WheelRoll>(STILL_WHEEL)
    return createElement('div', null,
      createElement(TimelineScroller, {
        ref: scrub.scrollerRef,
        topMs: TOP_MS,
        zoomIndex,
        dayWindow: { from: OLDEST_MS, to: TOP_MS },
        clusters: [],
        activity: NO_ACTIVITY,
        showMotionLane: false,
        showAudioLane: false,
        cardWidth: 200,
        viewportHeight: 600,
        indicatorOffsetPx: 60,
        isLive: positionMs === null,
        onScroll: scrub.onScroll,
        onScrollBeginDrag: scrub.onScrollBeginDrag,
        onScrollEndDrag: scrub.onScrollEndDrag,
        onMomentumScrollBegin: scrub.onMomentumScrollBegin,
        onMomentumScrollEnd: scrub.onMomentumScrollEnd,
        onWheel: options.steps === false ? undefined : (event: WheelEvent) => {
          const { roll, deltaMs } = turnWheelEvent(rollRef.current, event, zoomIndex)
          rollRef.current = roll
          if (deltaMs === null) return
          event.preventDefault()
          scrub.stepBy(deltaMs, false)
        },
        onClusterPress: () => undefined,
      }),
      createElement(TimelineKeyControl, {
        steps: { stepBy: scrub.stepBy, endHeldStep: scrub.endHeldStep, positionMs, oldestMs: OLDEST_MS, topMs: TOP_MS },
      }),
    )
  }
  const view = render(createElement(ThemeProvider, null, createElement(Probe)))
  const box = [...view.container.querySelectorAll('*')].find((el): el is HTMLElement => el instanceof HTMLElement && el.style.cursor === 'grab')
  if (box === undefined) throw new Error('no scroll box took the mouse')
  let top = positionMs === null ? 0 : Math.round((TOP_MS - positionMs) / msPerPixel(zoomIndex))
  Object.defineProperties(box, {
    scrollHeight: { value: 60_000 },
    clientHeight: { value: 600 },
    setPointerCapture: { value: () => undefined },
    releasePointerCapture: { value: () => undefined },
    hasPointerCapture: { value: () => false },
    scrollTop: {
      get: () => top,
      set: (next: number) => {
        const rounded = Math.round(next)
        if (rounded === top) return
        top = rounded
        box.dispatchEvent(new Event('scroll'))
      },
    },
    scroll: { value: (to: ScrollToOptions) => { box.scrollTop = to.top ?? 0 } },
  })
  return { box, slider: view.getByTestId(TIMELINE_KEY_CONTROL_TEST_ID), calls }
}

class MousePointer extends MouseEvent {
  readonly pointerId = 1
  constructor(type: string, init: MouseEventInit, readonly pointerType = 'mouse') {
    super(type, { bubbles: true, cancelable: true, ...init })
  }
}

const wait = (ms: number): void => { act(() => { vi.advanceTimersByTime(ms) }) }
const press = (box: Element, y: number): void => { act(() => { box.dispatchEvent(new MousePointer('pointerdown', { clientY: y, buttons: 1 })) }) }
const move = (y: number, buttons = 1): void => { act(() => { window.dispatchEvent(new MousePointer('pointermove', { clientY: y, buttons })) }) }
const release = (y: number): void => { act(() => { window.dispatchEvent(new MousePointer('pointerup', { clientY: y })) }) }
/** `px` of travel, `pxPerStep` every 16 ms. */
const drag = (from: number, to: number, pxPerStep: number): void => {
  const direction = Math.sign(to - from)
  for (let y = from; y !== to;) {
    y = direction > 0 ? Math.min(to, y + pxPerStep) : Math.max(to, y - pxPerStep)
    move(y)
    wait(16)
  }
}
const wheel = (box: Element, deltaY: number, wheelDeltaY: number, init: WheelEventInit = {}): WheelEvent => {
  const event = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true, ...init })
  Object.defineProperties(event, { wheelDeltaY: { value: wheelDeltaY }, timeStamp: { value: Date.now() } })
  act(() => { box.dispatchEvent(event) })
  return event
}
const keyDown = (target: Element, key: string, init: KeyboardEventInit = {}): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  act(() => { target.dispatchEvent(event) })
  return event
}
const keyUp = (target: Element, key: string): void => { act(() => { target.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true })) }) }

const HOUR_AGO = TOP_MS - 3_600_000

beforeEach(() => {
  setTestPlatform('web')
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  setTestPlatform('ios')
  vi.useRealTimers()
})

describe('dragging with the mouse', () => {
  it('moves the list with the hand and seeks once, after the button is up', () => {
    const { box, calls } = mount(HOUR_AGO)
    const before = box.scrollTop
    press(box, 300)
    drag(300, 200, 2)
    // Dragging up shows older footage. The first pixels only decide that this is a drag.
    expect(box.scrollTop).toBeGreaterThan(before + 90)
    expect(box.scrollTop).toBeLessThanOrEqual(before + 100)
    wait(1_000)
    expect(calls.commits).toEqual([])
    release(200)
    wait(2_000)
    expect(calls.commits).toHaveLength(1)
    expect(calls.commits[0]).toBeLessThan(HOUR_AGO)
  })

  it('glides after a fast release and still seeks once, at the resting place', () => {
    const { box, calls } = mount(HOUR_AGO)
    press(box, 500)
    drag(500, 200, 20)
    release(200)
    const atRelease = box.scrollTop
    wait(100)
    expect(box.scrollTop).toBeGreaterThan(atRelease)
    expect(calls.commits).toEqual([])
    wait(5_000)
    expect(calls.commits).toHaveLength(1)
    const drawnAt = TOP_MS - box.scrollTop * msPerPixel(CLOSEST)
    expect(Math.abs((calls.commits[0] ?? 0) - drawnAt)).toBeLessThan(5_000)
  })

  it('a press on the gliding list catches it: one seek, and no click', () => {
    const { box, calls } = mount(HOUR_AGO)
    const clicked = vi.fn()
    box.addEventListener('click', clicked)
    press(box, 500)
    drag(500, 200, 20)
    release(200)
    wait(100)
    press(box, 300)
    const caughtAt = box.scrollTop
    wait(500)
    expect(box.scrollTop).toBe(caughtAt)
    expect(calls.commits).toEqual([])
    release(300)
    act(() => { box.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
    wait(2_000)
    expect(calls.commits).toHaveLength(1)
    expect(clicked).not.toHaveBeenCalled()
  })

  it('a press that does not move is a click and no seek', () => {
    const { box, calls } = mount(HOUR_AGO)
    const clicked = vi.fn()
    box.addEventListener('click', clicked)
    press(box, 300)
    move(302)
    release(302)
    act(() => { box.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
    wait(2_000)
    expect(clicked).toHaveBeenCalledTimes(1)
    expect(calls.commits).toEqual([])
    expect(calls.moves).toEqual([])
  })

  it.each([
    ['the window loses the focus', () => { act(() => { window.dispatchEvent(new Event('blur')) }) }],
    ['the button came up where nothing was heard', () => { move(150, 0) }],
  ])('ends when %s', (_name, lose) => {
    const { box, calls } = mount(HOUR_AGO)
    press(box, 300)
    drag(300, 200, 20)
    lose()
    const at = box.scrollTop
    move(50)
    wait(2_000)
    expect(box.scrollTop).toBe(at)
    expect(calls.commits).toHaveLength(1)
  })

  it('leaves a finger, the other buttons and Control with the button to the browser', () => {
    const { box, calls } = mount(HOUR_AGO)
    const before = box.scrollTop
    for (const down of [
      new MousePointer('pointerdown', { clientY: 300, buttons: 1 }, 'touch'),
      new MousePointer('pointerdown', { clientY: 300, button: 2, buttons: 2 }),
      new MousePointer('pointerdown', { clientY: 300, buttons: 1, ctrlKey: true }),
    ]) {
      act(() => { box.dispatchEvent(down) })
      move(200)
      release(200)
    }
    wait(1_000)
    expect(box.scrollTop).toBe(before)
    expect(calls.commits).toEqual([])
  })

  it('selects no text while the button is down, and lets it be selected after', () => {
    const { box } = mount(HOUR_AGO)
    const select = (): boolean => document.dispatchEvent(new Event('selectstart', { cancelable: true }))
    press(box, 300)
    expect(select()).toBe(false)
    release(300)
    expect(select()).toBe(true)
  })

  it('starts from the exact place, not from the pixel under the playhead', () => {
    const position = HOUR_AGO + 20_000
    const { box, calls } = mount(position, { zoomIndex: 0 })
    press(box, 300)
    drag(300, 295, 5)
    drag(295, 294, 1)
    release(294)
    wait(2_000)
    // At the widest zoom a pixel is 53 s; a slow drag moves one second a pixel from where the player IS.
    expect(position - (calls.commits[0] ?? 0)).toBe(1_000)
  })

  it('goes live at the live edge instead of seeking there', () => {
    const { box, calls } = mount(TOP_MS - 60_000)
    press(box, 300)
    drag(300, 400, 10)
    release(400)
    wait(2_000)
    expect(calls.live).toBeGreaterThan(0)
    expect(calls.commits).toEqual([])
  })
})

describe('the wheel', () => {
  it('turned slowly moves one second a notch at the closest zoom, and a turn is one seek', () => {
    const { box, calls } = mount(HOUR_AGO)
    for (let i = 0; i < 7; i++) {
      expect(wheel(box, 100, -120).defaultPrevented).toBe(true)
      wait(200)
    }
    expect(calls.commits).toEqual([])
    wait(2_000)
    expect(calls.commits).toEqual([HOUR_AGO - 7_000])
  })

  it('rolled quickly crosses an hour at the closest zoom in one seek', () => {
    const { box, calls } = mount(HOUR_AGO)
    for (let i = 0; i < 25; i++) {
      wheel(box, 100, -120)
      wait(40)
    }
    expect(calls.commits).toEqual([])
    wait(2_000)
    expect(calls.commits).toHaveLength(1)
    expect(HOUR_AGO - (calls.commits[0] ?? HOUR_AGO)).toBeGreaterThan(3_600_000)
  })

  it('leaves a trackpad, the browser zoom and a list without a position to the browser', () => {
    const { box } = mount(HOUR_AGO)
    expect(wheel(box, 3, -9).defaultPrevented).toBe(false)
    expect(wheel(box, 100, -120, { ctrlKey: true }).defaultPrevented).toBe(false)
    cleanup()
    expect(wheel(mount(HOUR_AGO, { steps: false }).box, 100, -120).defaultPrevented).toBe(false)
  })
})

describe('the arrow keys on the slider', () => {
  it('move one second, or ten with Shift, and seek once when the key is let go', () => {
    const { slider, calls } = mount(HOUR_AGO)
    expect(keyDown(slider, 'ArrowLeft').defaultPrevented).toBe(true)
    wait(500)
    keyDown(slider, 'ArrowLeft', { shiftKey: true })
    wait(500)
    expect(calls.commits).toEqual([])
    keyUp(slider, 'ArrowLeft')
    wait(2_000)
    expect(calls.commits).toEqual([HOUR_AGO - 11_000])
  })

  it('leave live with one press, and say the time', () => {
    const { slider, calls } = mount(null)
    expect(slider.getAttribute('aria-valuetext')).toBe('LIVE')
    keyDown(slider, 'ArrowDown')
    keyUp(slider, 'ArrowDown')
    wait(2_000)
    expect(calls.commits).toEqual([TOP_MS - 16_000])
    cleanup()
    const recorded = mount(HOUR_AGO).slider
    expect(recorded.getAttribute('role')).toBe('slider')
    expect(recorded.getAttribute('aria-valuenow')).toBe(String(HOUR_AGO / 1_000))
    expect(recorded.getAttribute('aria-valuetext')).toMatch(/:\d\d/)
  })

  it('do nothing for another key', () => {
    const { slider, calls } = mount(HOUR_AGO)
    expect(keyDown(slider, 'ArrowLeft', { altKey: true }).defaultPrevented).toBe(false)
    expect(keyDown(slider, 'a').defaultPrevented).toBe(false)
    wait(1_000)
    expect(calls.moves).toEqual([])
  })
})

describe('the glide', () => {
  it('has no speed after a pause before the release', () => {
    expect(releaseSpeed([{ y: 0, atMs: 0 }, { y: 100, atMs: 50 }], 500)).toBe(0)
    expect(releaseSpeed([{ y: 0, atMs: 0 }, { y: 100, atMs: 50 }], 50)).toBe(2)
  })
  it('slows down as a native list does, whatever the frame rate', () => {
    const once = glideStep(2, 32)
    const first = glideStep(2, 16)
    const second = glideStep(first.speed, 16)
    expect(first.travelPx + second.travelPx).toBeCloseTo(once.travelPx, 6)
    expect(glideStep(1, 1_000).speed).toBeCloseTo(0.135, 2)
  })
})
