// @vitest-environment jsdom
/**
 * The mouse on the timeline, from the button to the ONE seek (planning#1722): the real `TimelineScroller` and the real
 * scrub hook on react-native-web's own ScrollView. jsdom lays nothing out, so the box's height is given and a written
 * `scrollTop` fires the `scroll` event a browser would.
 */
import { createElement, type FunctionComponent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { COMMIT_DEDUPE_TOLERANCE_MS, selectActiveEpoch, usePlaybackMachine, type PlaybackControlSink } from '@dominevo/ui-library/playback'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../../../../app/i18n.js'
import { CAMERA_CARD_PARTS } from '../camera-card-parts.js'
import { setTestPlatform } from '../../../../testing/platform-control.js'
import { ThemeProvider } from '../../../../theme/theme-provider.js'
import { glideStep, releaseSpeed } from '../../../../lib/mouse-drag-scroll.js'
import { TimelineKeyControl, TIMELINE_KEY_CONTROL_TEST_ID, type TimelineKeyControlHandle } from '../TimelineKeyControl.js'
import { TimelineScroller } from '../../../../timeline/TimelineScroller.js'
import type { DragClock } from '../../../../timeline/timeline-drag-clock.js'
import { msPerPixel } from '../../../../timeline/timeline-geometry.js'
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
  /** What the player, or every tile of a wall, was told last. */
  told: string
}

interface Mounted {
  readonly box: HTMLElement
  readonly slider: HTMLElement
  readonly calls: Calls
  /** What the app does around the list, each as the theater does it. */
  readonly app: AppActions
  /** The seconds the clock on the playhead shows; `null` while it is not drawn. */
  readonly clock: () => number | null
  readonly setHidden: (hidden: boolean) => void
  readonly unmount: () => void
}

interface AppActions {
  /** A jog, another day, a card: the player seeks and the list follows. */
  seek: (epochMs: number) => void
  /** The player went live by itself: nobody scrolls the list. */
  playerGoesLive: () => void
  goLiveButton: () => void
  /** The list is put somewhere by the app, whatever for. */
  place: (offset: number) => void
  zoom: (zoomIndex: number) => void
  /** The hand is on the day bar and has not let go. */
  heatmapDrag: (epochMs: number) => void
  hide: (hidden: boolean) => void
  /** The live edge moves on, as it does every second. */
  tick: (ms: number) => void
  armSelection: () => void
}

const NO_ACTIVITY = { recording: [], motion: [], audio: [] }

interface MountOptions {
  readonly steps?: boolean
  readonly mouseDrag?: boolean
  readonly zoomIndex?: number
}

function mount(startMs: number | null, options: MountOptions = {}): Mounted {
  const calls: Calls = { commits: [], moves: [], live: 0, told: startMs === null ? 'live' : `play ${startMs}` }
  const sink: PlaybackControlSink = {
    scrubStart: () => { calls.told = 'still' },
    scrubTo: () => { calls.told = 'still' },
    scrubCommit: (epoch) => { calls.told = `play ${epoch}` },
    seek: (epoch) => { calls.told = `play ${epoch}` },
    goLive: () => { calls.told = 'live' },
  }
  const nothing = (): void => undefined
  const app: AppActions = { seek: nothing, playerGoesLive: nothing, goLiveButton: nothing, place: nothing, zoom: nothing, heatmapDrag: nothing, hide: nothing, tick: nothing, armSelection: nothing }
  let dragClock: DragClock | null = null
  const startZoom = options.zoomIndex ?? CLOSEST
  const Probe: FunctionComponent = () => {
    // The real machine, as a camera and a wall have it.
    const playback = usePlaybackMachine(sink)
    const adopted = useRef(false)
    useLayoutEffect(() => {
      if (!adopted.current && startMs !== null) playback.adoptSeek(startMs, 'timeline')
      adopted.current = true
    }, [playback])
    const positionMs = selectActiveEpoch(playback.state)
    const [hidden, setHiddenProp] = useState(false)
    const [zoomIndex, setZoomIndex] = useState(startZoom)
    const [topMs, setTopMs] = useState(TOP_MS)
    const [selectionArmed, setSelectionArmed] = useState(false)
    const scrub = useTimelineScrub({
      deviceId: 1,
      topMs,
      zoomIndex,
      isLive: positionMs === null,
      selectionArmed,
      indicatorPx: 60,
      viewportHeight: 600,
      timelineFromMs: OLDEST_MS,
      lookbackDays: 1,
      maxLookbackDays: 30,
      positionMs,
      seeking: playback.state.mode === 'seeking',
      hidden,
      onSeek: playback.seek,
      onScrubBegin: playback.beginScrub,
      onScrubMove: (epoch, source) => { calls.moves.push(epoch); playback.moveScrub(epoch, source) },
      onScrubCommit: (epoch, source) => { calls.commits.push(epoch); playback.commitScrub(epoch, source) },
      onGoLive: () => { calls.live += 1; playback.goLive() },
      onScrollOffset: () => undefined,
      onExtendLookback: () => undefined,
    })
    const offsetAt = (epochMs: number, zoom: number): number => (TOP_MS - epochMs) / msPerPixel(zoom)
    useEffect(() => {
      app.seek = (epochMs) => { playback.seek(epochMs, 'timeline'); scrub.scrollListTo(offsetAt(epochMs, zoomIndex), false) }
      app.playerGoesLive = () => playback.goLive()
      app.goLiveButton = () => { scrub.scrollListTo(0, true); playback.goLive() }
      app.heatmapDrag = (epochMs) => { playback.beginScrub('heatmap'); playback.moveScrub(epochMs, 'heatmap') }
      app.hide = (next) => setHiddenProp(next)
      app.place = (offset) => scrub.scrollListTo(offset, false)
      app.zoom = (next) => setZoomIndex(next)
      app.tick = (ms) => setTopMs((now) => now + ms)
      app.armSelection = () => setSelectionArmed(true)
      dragClock = scrub.dragClock
    })
    const zoomed = useRef(startZoom)
    useEffect(() => {
      if (zoomed.current === zoomIndex) return
      zoomed.current = zoomIndex
      scrub.scrollListTo(offsetAt(calls.moves.at(-1) ?? TOP_MS, zoomIndex), false)
    }, [zoomIndex, scrub])
    const rollRef = useRef<WheelRoll>(STILL_WHEEL)
    const keysRef = useRef<TimelineKeyControlHandle>(null)
    return createElement('div', null,
      createElement(TimelineScroller, {
        ...CAMERA_CARD_PARTS,
        ref: scrub.scrollerRef,
        topMs,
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
        onGlideAbandoned: scrub.onGlideAbandoned,
        onMousePressEnd: () => keysRef.current?.focus(),
        mouseDrag: options.mouseDrag ?? true,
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
        ref: keysRef,
        steps: { stepBy: scrub.stepBy, endHeldStep: scrub.endHeldStep, spoken: scrub.spoken, speakPosition: scrub.speakPosition, oldestMs: OLDEST_MS },
      }),
    )
  }
  const view = render(createElement(ThemeProvider, null, createElement(Probe)))
  const box = scrollBoxOf(view.container)
  let top = startMs === null ? 0 : Math.round((TOP_MS - startMs) / msPerPixel(startZoom))
  let hidden = false
  Object.defineProperties(box, {
    scrollHeight: { get: () => (hidden ? 0 : 60_000) },
    clientHeight: { get: () => (hidden ? 0 : 600) },
    offsetHeight: { get: () => (hidden ? 0 : 600) },
    setPointerCapture: { value: () => undefined },
    releasePointerCapture: { value: () => undefined },
    hasPointerCapture: { value: () => false },
    scrollTop: {
      get: () => (hidden ? 0 : top),
      set: (next: number) => {
        const rounded = Math.round(next)
        if (hidden || rounded === top) return
        top = rounded
        box.dispatchEvent(new Event('scroll'))
      },
    },
    scroll: { value: (to: ScrollToOptions) => { box.scrollTop = to.top ?? 0 } },
  })
  const setHidden = (next: boolean): void => {
    hidden = next
    act(() => app.hide(next))
  }
  return { box, slider: view.getByTestId(TIMELINE_KEY_CONTROL_TEST_ID), calls, app, clock: () => dragClock?.read()?.second ?? null, setHidden, unmount: view.unmount }
}

/** react-native-web's scroll box: the one element that scrolls up and down. */
function scrollBoxOf(container: Element): HTMLElement {
  const box = [...container.querySelectorAll('*')].find((el): el is HTMLElement =>
    el instanceof HTMLElement && getComputedStyle(el).overflowY === 'auto')
  if (box === undefined) throw new Error('no scroll box')
  return box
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

describe('the clock on the playhead', () => {
  const second = (ms: number): number => Math.floor(ms / 1_000)

  it.each([['closest', 5], ['half an hour', 4], ['widest', 0]])('shows while dragging what a release lands on, zoom %s', (_name, zoomIndex) => {
    const { box, calls, clock } = mount(HOUR_AGO, { zoomIndex })
    expect(clock()).toBeNull()
    press(box, 300)
    expect(clock()).toBeNull()
    drag(300, 200, 2)
    wait(500)
    const shown = clock()
    expect(shown).not.toBeNull()
    release(200)
    expect(clock()).toBeNull()
    wait(2_000)
    expect(calls.commits).toHaveLength(1)
    expect(second(calls.commits[0] ?? 0)).toBe(shown)
  })

  it('counts single seconds on a careful drag at the widest zoom, not the 53 s a pixel is wide', () => {
    const position = HOUR_AGO + 20_000
    const { box, calls, clock } = mount(position, { zoomIndex: 0 })
    press(box, 300)
    drag(300, 295, 5)
    drag(295, 294, 1)
    expect(clock()).toBe(second(position - 1_000))
    release(294)
    wait(2_000)
    expect(calls.commits).toEqual([position - 1_000])
  })

  it('follows the live edge while the hand holds still, as the release does', () => {
    const { box, calls, clock, app } = mount(HOUR_AGO)
    press(box, 300)
    drag(300, 200, 2)
    const before = clock() ?? 0
    for (let i = 0; i < 3; i++) {
      wait(1_000)
      act(() => app.tick(1_000))
    }
    expect((clock() ?? 0) - before).toBe(3)
    const shown = clock()
    release(200)
    wait(2_000)
    expect(second(calls.commits[0] ?? 0)).toBe(shown)
  })

  it('shows now at the live edge, where a release is live', () => {
    const { box, calls, clock } = mount(TOP_MS - 60_000)
    press(box, 300)
    // Ten seconds or so short of the edge, which is inside its tolerance.
    drag(300, 366, 6)
    expect(box.scrollTop).toBeGreaterThan(0)
    expect(clock()).toBe(second(TOP_MS))
    release(366)
    wait(2_000)
    expect(calls.commits).toEqual([])
    expect(calls.told).toBe('live')
  })

  it('stays on the last place at the live edge while a selection is armed', () => {
    const { box, calls, clock, app } = mount(TOP_MS - 60_000)
    act(() => app.armSelection())
    press(box, 300)
    drag(300, 330, 5)
    const shown = clock()
    drag(330, 400, 10)
    expect(clock()).toBe(second(calls.moves.at(-1) ?? 0))
    expect(clock()).toBeGreaterThanOrEqual(shown ?? 0)
    expect(clock()).toBeLessThan(second(TOP_MS))
  })

  it('goes at a glide, at a wheel turn, at a key and when the list is taken away', () => {
    const { box, slider, clock, setHidden } = mount(HOUR_AGO)
    fling(box)
    expect(clock()).toBeNull()
    wait(5_000)
    wheel(box, 100, -120)
    expect(clock()).toBeNull()
    keyDown(slider, 'ArrowLeft')
    keyUp(slider, 'ArrowLeft')
    expect(clock()).toBeNull()
    wait(2_000)
    press(box, 300)
    drag(300, 200, 2)
    expect(clock()).not.toBeNull()
    setHidden(true)
    release(200)
    expect(clock()).toBeNull()
  })
})

describe('a change of zoom in the middle of a drag', () => {
  it('keeps the time under the playhead from 30m to 15m, and the seek lands on it', () => {
    const { box, calls, clock, app } = mount(HOUR_AGO, { zoomIndex: 4 })
    press(box, 300)
    drag(300, 200, 2)
    const at = calls.moves.at(-1) ?? 0
    const before = box.scrollTop
    act(() => app.zoom(CLOSEST))
    expect(box.scrollTop / before).toBeCloseTo(2, 1)
    // The list is put at the last place the player was told, one throttled sample behind the hand.
    expect(Math.abs((clock() ?? 0) - at / 1_000)).toBeLessThan(2)
    wait(200)
    const shown = clock()
    release(200)
    wait(2_000)
    expect(Math.floor((calls.commits[0] ?? 0) / 1_000)).toBe(shown)
    expect(Math.abs((calls.commits[0] ?? 0) - at)).toBeLessThan(5_000)
  })
})

/** A fast release: the list glides on for about two seconds. */
const fling = (box: Element): void => {
  press(box, 500)
  drag(500, 200, 20)
  release(200)
  wait(200)
}

describe('a glide that something else takes over', () => {
  it.each<[string, (app: AppActions) => void, number]>([
    ['a jog or another day', (app) => app.seek(HOUR_AGO - 7 * 3_600_000), HOUR_AGO - 7 * 3_600_000],
    ['the list being put elsewhere', (app) => app.place(9_000), TOP_MS - 9_000 * msPerPixel(CLOSEST)],
  ])('ends at %s, and seeks nowhere', (_name, takeOver, expectedMs) => {
    const { box, calls, app } = mount(HOUR_AGO)
    fling(box)
    act(() => takeOver(app))
    wait(5_000)
    expect(calls.commits).toEqual([])
    expect(Math.abs(TOP_MS - box.scrollTop * msPerPixel(CLOSEST) - expectedMs)).toBeLessThan(2_000)
  })

  it('ends when the player goes live by itself, and does not pull it back', () => {
    const { box, calls, app } = mount(HOUR_AGO)
    fling(box)
    act(() => app.playerGoesLive())
    const at = box.scrollTop
    wait(5_000)
    expect(box.scrollTop).toBe(at)
    expect(calls.commits).toEqual([])
  })

  it('Go live then an arrow key: the step starts at the live edge, not where the glide was', () => {
    const { box, slider, calls, app } = mount(HOUR_AGO)
    fling(box)
    act(() => app.goLiveButton())
    wait(1_000)
    keyDown(slider, 'ArrowLeft')
    keyUp(slider, 'ArrowLeft')
    wait(2_000)
    expect(calls.commits).toEqual([TOP_MS - 16_000])
  })

  it('an arrow key takes over from where the glide has got to', () => {
    const { box, slider, calls } = mount(HOUR_AGO)
    fling(box)
    keyDown(slider, 'ArrowLeft')
    const from = calls.moves.at(-2) ?? 0
    keyUp(slider, 'ArrowLeft')
    wait(5_000)
    expect(calls.commits).toEqual([from - 1_000])
  })

  it('a wheel notch takes over with one seek of its own', () => {
    const { box, calls } = mount(HOUR_AGO)
    fling(box)
    wheel(box, 100, -120)
    wait(5_000)
    expect(calls.commits).toEqual([calls.moves.at(-1)])
  })

  it('a list that is hidden ends it: no go-live from its offset 0 and no seek', () => {
    const { box, calls, setHidden } = mount(HOUR_AGO)
    fling(box)
    setHidden(true)
    act(() => { box.dispatchEvent(new Event('scroll')) })
    wait(5_000)
    setHidden(false)
    wait(5_000)
    expect(calls.live).toBe(0)
    expect(calls.commits).toEqual([])
  })

  it('ends when the browser scrolls the list elsewhere, and does not pull it back', () => {
    const { box, calls } = mount(HOUR_AGO)
    fling(box)
    act(() => { box.scrollTop = 9_000 })
    wait(60)
    expect(box.scrollTop).toBe(9_000)
    const moves = calls.moves.length
    wait(5_000)
    expect(calls.moves).toHaveLength(moves)
    expect(calls.commits).toEqual([])
  })

  it('a trackpad scroll reported after the list was hidden does not go live', () => {
    const { box, calls, setHidden } = mount(HOUR_AGO)
    act(() => { box.scrollTop += 200 })
    setHidden(true)
    wait(2_000)
    expect(calls.live).toBe(0)
  })

  it('a list hidden under the hand ends the drag the same way', () => {
    const { box, calls, setHidden } = mount(HOUR_AGO)
    press(box, 500)
    drag(500, 400, 10)
    setHidden(true)
    move(380)
    release(380)
    wait(5_000)
    expect(calls.live).toBe(0)
    expect(calls.commits).toEqual([])
  })

  it('goes on through a change of zoom at its own place, and still seeks once', () => {
    const { box, calls, app } = mount(HOUR_AGO)
    fling(box)
    const before = calls.moves.length
    act(() => app.zoom(3))
    wait(5_000)
    expect(calls.moves.length).toBeGreaterThan(before + 3)
    expect(calls.commits).toHaveLength(1)
  })

  it('stops with the list, and leaves nothing listening', () => {
    const { box, calls, unmount } = mount(HOUR_AGO)
    fling(box)
    unmount()
    const at = box.scrollTop
    const moves = calls.moves.length
    wait(5_000)
    press(box, 300)
    move(200)
    release(200)
    wait(2_000)
    expect(box.scrollTop).toBe(at)
    expect(box.style.cursor).toBe('')
    expect(calls.moves).toHaveLength(moves)
    expect(calls.commits).toEqual([])
  })
})

/** Under a second past it: a seek to the very place of the last one is dropped by the player. */
const BACK_AN_HOUR_AGO = HOUR_AGO + COMMIT_DEDUPE_TOLERANCE_MS + 1

describe('the player after a dropped gesture', () => {
  it.each<[string, number | null, string]>([
    ['live stays live', null, 'live'],
    ['a recording goes on from where it was', HOUR_AGO, `play ${BACK_AN_HOUR_AGO}`],
  ])('is not left on a still when the timeline is hidden: %s', (_name, startMs, told) => {
    const { box, calls, setHidden } = mount(startMs)
    const before = box.scrollTop
    fling(box)
    expect(calls.told).toBe('still')
    setHidden(true)
    wait(1_000)
    expect(calls.told).toBe(told)
    expect(calls.commits).toEqual([])
    setHidden(false)
    wait(1_000)
    expect(Math.abs(box.scrollTop - before)).toBeLessThanOrEqual(1)
    expect(calls.told).toBe(told)
  })

  it('nor when the timeline goes away', () => {
    const { box, calls, unmount } = mount(null)
    fling(box)
    unmount()
    wait(1_000)
    expect(calls.told).toBe('live')
  })

  it('nor when only the glide was stopped', () => {
    const { box, calls } = mount(HOUR_AGO)
    fling(box)
    wheel(box, 0, 0)
    wait(5_000)
    expect(calls.told).toBe(`play ${BACK_AN_HOUR_AGO}`)
  })

  it('stays with whoever took it over', () => {
    const { box, calls, app } = mount(HOUR_AGO)
    fling(box)
    act(() => app.heatmapDrag(HOUR_AGO - 5 * 3_600_000))
    wait(5_000)
    expect(calls.told).toBe('still')
    act(() => app.seek(HOUR_AGO - 6 * 3_600_000))
    wait(1_000)
    expect(calls.told).toBe(`play ${HOUR_AGO - 6 * 3_600_000}`)
  })
})

describe('where the mouse does not drag', () => {
  it.each<[string, 'ios' | 'web', boolean]>([
    ['on a phone', 'ios', true],
    ['in a list of files or of a plugin', 'web', false],
  ])('%s', (_name, platform, mouseDrag) => {
    setTestPlatform(platform)
    const { box, calls } = mount(HOUR_AGO, { mouseDrag })
    const before = box.scrollTop
    press(box, 500)
    expect(document.dispatchEvent(new Event('selectstart', { cancelable: true }))).toBe(true)
    drag(500, 200, 20)
    release(200)
    wait(2_000)
    expect(box.style.cursor).toBe('')
    expect(box.scrollTop).toBe(before)
    expect(calls.moves).toEqual([])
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
    // Full notches cover 100 px, 88 s each.
    for (let i = 0; i < 45; i++) {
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
    act(() => recorded.focus())
    expect(recorded.getAttribute('role')).toBe('slider')
    expect(recorded.getAttribute('aria-valuenow')).toBe(String(HOUR_AGO / 1_000))
    expect(recorded.getAttribute('aria-valuetext')).toMatch(/:\d\d/)
  })

  it.each<[string, (box: Element) => void]>([
    ['a press', (box) => { press(box, 300); release(300) }],
    ['a drag', (box) => { press(box, 300); drag(300, 200, 2); release(200) }],
  ])('work after %s with the mouse, without a ring for the mouse', (_name, hand) => {
    const { box, slider, calls } = mount(HOUR_AGO)
    hand(box)
    wait(2_000)
    expect(document.activeElement).toBe(slider)
    expect(slider.style.outlineWidth).toBe('0px')
    const from = calls.commits.at(-1) ?? HOUR_AGO
    keyDown(slider, 'ArrowLeft')
    keyUp(slider, 'ArrowLeft')
    wait(2_000)
    expect(calls.commits.at(-1)).toBe(from - 1_000)
  })

  it('say the time of a step or a drag, and not every second of the running player', () => {
    const { box, slider, app, calls } = mount(HOUR_AGO)
    const said = (): number => Number(slider.getAttribute('aria-valuenow'))
    act(() => slider.focus())
    const before = said()
    for (let second = 1; second <= 90; second++) {
      wait(1_000)
      act(() => app.seek(HOUR_AGO + second * 1_000))
      expect(said()).toBe(before)
    }
    keyDown(slider, 'ArrowLeft')
    expect(said()).toBe((HOUR_AGO + 89_000) / 1_000)
    keyUp(slider, 'ArrowLeft')
    wait(2_000)
    fling(box)
    wait(5_000)
    expect(said()).toBe(Math.floor((calls.commits.at(-1) ?? 0) / 1_000))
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
