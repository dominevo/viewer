// @vitest-environment jsdom
/**
 * The clock on the playhead in the app (planning#1722). A phone reports the drag itself, and it can owe the end of one:
 * a touch the system cancels and a list that is mounted anew under the finger report none. The clock must not stay up.
 *
 * The real scrub hook and the real `TimelineScroller`; the begin and the end of a drag, which react-native-web does not
 * report, are said by hand.
 */
import { createElement, type FunctionComponent } from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../../../../app/i18n.js'
import { CAMERA_CARD_PARTS } from '../camera-card-parts.js'
import { emitAppState, setTestAppState } from '../../../../testing/app-state-control.js'
import { setTestPlatform } from '../../../../testing/platform-control.js'
import { ThemeProvider } from '../../../../theme/theme-provider.js'
import { epochToOffset, msPerPixel } from '../../../../timeline/timeline-geometry.js'
import type { ScrollReport } from '../../../../hooks/use-mouse-drag-scroll.js'
import { TimelineScroller } from '../../../../timeline/TimelineScroller.js'
import { useTimelineScrub, type TimelineScrub } from '../use-timeline-scrub.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

const TOP_MS = Date.UTC(2026, 11, 29, 12, 0, 0)
const OLDEST_MS = TOP_MS - 24 * 3_600_000
const CLOSEST = 5
/** An hour ago. */
const START_PX = epochToOffset(TOP_MS - 3_600_000, TOP_MS, CLOSEST)
const IDLE_MS = 10_000

interface Surface {
  readonly topMs: number
  readonly zoomIndex: number
  readonly hidden: boolean
  /** The shape of the screen: another one mounts the list under another parent. */
  readonly shape: 'stack' | 'wide'
}

interface Phone {
  readonly scrub: () => TimelineScrub
  readonly commits: number[]
  readonly moves: number[]
  readonly clock: () => number | null
  readonly set: (change: Partial<Surface>) => void
  readonly begin: (offset: number) => void
  readonly scroll: (offset: number) => void
  readonly end: (offset: number) => void
}

const at = (y: number): ScrollReport => ({ nativeEvent: { contentOffset: { y } } })

const wait = (ms: number): void => { act(() => { vi.advanceTimersByTime(ms) }) }

/** react-native-web's scroll box: the one element that scrolls up and down. */
function scrollBoxOf(container: Element): Element {
  const box = [...container.querySelectorAll('*')].find((el) => getComputedStyle(el).overflowY === 'auto')
  if (box === undefined) throw new Error('no scroll box')
  return box
}

function mount(): Phone {
  const commits: number[] = []
  const moves: number[] = []
  let api: TimelineScrub | null = null
  let surface: Surface = { topMs: TOP_MS, zoomIndex: CLOSEST, hidden: false, shape: 'stack' }
  const nothing = (): void => undefined
  const Probe: FunctionComponent<Surface> = ({ topMs, zoomIndex, hidden, shape }) => {
    const scrub = useTimelineScrub({
      deviceId: 1,
      topMs,
      zoomIndex,
      hidden,
      isLive: false,
      selectionArmed: false,
      indicatorPx: 60,
      viewportHeight: 600,
      timelineFromMs: OLDEST_MS,
      lookbackDays: 1,
      maxLookbackDays: 30,
      onScrubBegin: nothing,
      onScrubMove: (epoch) => { moves.push(epoch) },
      onScrubCommit: (epoch) => { commits.push(epoch) },
      onGoLive: nothing,
      onScrollOffset: nothing,
      onExtendLookback: nothing,
    })
    api = scrub
    const list = createElement(TimelineScroller, {
      ...CAMERA_CARD_PARTS,
      ref: scrub.scrollerRef,
      topMs,
      zoomIndex,
      dayWindow: { from: OLDEST_MS, to: TOP_MS },
      clusters: [],
      activity: { recording: [], motion: [], audio: [] },
      showMotionLane: false,
      showAudioLane: false,
      cardWidth: 200,
      viewportHeight: 600,
      indicatorOffsetPx: 60,
      isLive: false,
      onScroll: scrub.onScroll,
      onListGone: scrub.onListGone,
      onClusterPress: nothing,
    })
    return shape === 'wide' ? createElement('section', null, list) : createElement('div', null, list)
  }
  const tree = (): ReturnType<typeof createElement> => createElement(ThemeProvider, null, createElement(Probe, surface))
  const view = render(tree())
  const scrub = (): TimelineScrub => {
    if (api === null) throw new Error('the hook did not run')
    return api
  }
  return {
    scrub,
    commits,
    moves,
    clock: () => scrub().dragClock.read()?.second ?? null,
    set: (change) => {
      surface = { ...surface, ...change }
      view.rerender(tree())
    },
    begin: (offset) => act(() => scrub().onScrollBeginDrag(at(offset))),
    scroll: (offset) => {
      // react-native-web tells of one move a frame.
      wait(16)
      const box = scrollBoxOf(view.container)
      box.scrollTop = offset
      act(() => { box.dispatchEvent(new Event('scroll')) })
    },
    end: (offset) => act(() => scrub().onScrollEndDrag(at(offset))),
  }
}

/** A finger takes the list and moves it by `px`, a pixel a frame; nothing says that it let go. */
function dragged(px = 40): Phone {
  const phone = mount()
  phone.begin(START_PX)
  for (let i = 1; i <= px; i += 1) {
    phone.scroll(START_PX + i)
  }
  expect(phone.clock()).not.toBeNull()
  return phone
}

beforeEach(() => {
  setTestPlatform('android')
  setTestAppState('active')
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  setTestPlatform('ios')
  vi.useRealTimers()
})

describe('a drag the phone reports to its end', () => {
  it.each(['ios', 'android'] as const)('shows from the first touch what the release commits, on %s', (platform) => {
    setTestPlatform(platform)
    const phone = mount()
    expect(phone.clock()).toBeNull()
    phone.begin(START_PX)
    expect(phone.clock()).toBe(Math.floor((TOP_MS - START_PX * msPerPixel(CLOSEST)) / 1_000))
    for (let i = 1; i <= 40; i += 1) {
      phone.scroll(START_PX + i)
      expect(phone.clock()).not.toBeNull()
    }
    wait(200)
    const shown = phone.clock()
    phone.end(START_PX + 40)
    expect(phone.clock()).toBeNull()
    wait(2_000)
    expect(phone.commits.map((ms) => Math.floor(ms / 1_000))).toEqual([shown])
  })

  it('stays through a change of zoom that keeps the place', () => {
    const phone = dragged()
    phone.set({ zoomIndex: 4 })
    const offset = epochToOffset(phone.moves.at(-1) ?? 0, TOP_MS, 4)
    act(() => phone.scrub().scrollListTo(offset, false))
    expect(phone.clock()).not.toBeNull()
    phone.scroll(offset)
    expect(phone.clock()).not.toBeNull()
  })
})

describe('a drag whose end is never reported', () => {
  it('ends when the list is mounted anew in another shape', () => {
    const phone = dragged()
    phone.set({ shape: 'wide' })
    expect(phone.clock()).toBeNull()
    // The new list says where it is, and the live edge moves on: neither is a hand.
    phone.scroll(0)
    phone.set({ topMs: TOP_MS + 1_000 })
    expect(phone.clock()).toBeNull()
  })

  it('ends when the timeline is hidden', () => {
    const phone = dragged()
    phone.set({ hidden: true })
    expect(phone.clock()).toBeNull()
    phone.set({ hidden: false, topMs: TOP_MS + 1_000 })
    expect(phone.clock()).toBeNull()
  })

  it.each(['inactive', 'background'] as const)('ends when the app becomes %s', (state) => {
    const phone = dragged()
    act(() => emitAppState(state))
    expect(phone.clock()).toBeNull()
    act(() => emitAppState('active'))
    phone.set({ topMs: TOP_MS + 1_000 })
    expect(phone.clock()).toBeNull()
  })

  it('ends when the app puts the list somewhere else, and its own reports do not bring it back', () => {
    const phone = dragged()
    act(() => phone.scrub().scrollListTo(200, true))
    expect(phone.clock()).toBeNull()
    phone.scroll(1_000)
    phone.scroll(200)
    phone.set({ topMs: TOP_MS + 1_000 })
    expect(phone.clock()).toBeNull()
  })

  it('ends when the list glides', () => {
    const phone = dragged()
    act(() => phone.scrub().onMomentumScrollBegin())
    expect(phone.clock()).toBeNull()
    phone.scroll(START_PX + 80)
    expect(phone.clock()).toBeNull()
  })

  it('ends after ten seconds without a move, the live edge moving or not, and the next move shows it again', () => {
    const phone = dragged()
    for (let second = 1; second < IDLE_MS / 1_000; second += 1) {
      wait(1_000)
      phone.set({ topMs: TOP_MS + second * 1_000 })
      phone.scroll(START_PX + 40)
    }
    expect(phone.clock()).not.toBeNull()
    wait(1_000)
    expect(phone.clock()).toBeNull()
    phone.set({ topMs: TOP_MS + IDLE_MS })
    phone.scroll(START_PX + 40)
    expect(phone.clock()).toBeNull()
    phone.scroll(START_PX + 41)
    expect(phone.clock()).not.toBeNull()
    wait(IDLE_MS)
    expect(phone.clock()).toBeNull()
  })
})

describe('the finger the hook still believes in', () => {
  /** A step is refused while a finger has the list, so it tells what the hook believes. */
  const stepIsTaken = (phone: Phone): boolean => {
    const before = phone.scrub().scrollerRef.current
    if (before === null) throw new Error('no list')
    const scrolled = vi.spyOn(before, 'scrollToOffset')
    act(() => phone.scrub().stepBy(-1_000, true))
    return scrolled.mock.calls.length > 0
  }

  it('is forgotten where the drag is surely over', () => {
    const anew = dragged()
    anew.set({ shape: 'wide' })
    expect(stepIsTaken(anew)).toBe(true)
    const away = dragged()
    act(() => emitAppState('background'))
    act(() => emitAppState('active'))
    expect(stepIsTaken(away)).toBe(true)
    const gliding = dragged()
    act(() => gliding.scrub().onMomentumScrollBegin())
    expect(stepIsTaken(gliding)).toBe(true)
  })

  it('is kept where it may still be down', () => {
    const still = dragged()
    wait(IDLE_MS)
    expect(still.clock()).toBeNull()
    expect(stepIsTaken(still)).toBe(false)
    const covered = dragged()
    act(() => emitAppState('inactive'))
    act(() => emitAppState('active'))
    expect(stepIsTaken(covered)).toBe(false)
  })
})
