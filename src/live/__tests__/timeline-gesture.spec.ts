/** planning#1368 — the `live:timeline` line as a table: what the finger did and the page said, and the line that makes. */
import { describe, expect, it } from 'vitest'

import {
  beginTimelineGesture,
  gestureAsked,
  gestureEnding,
  gestureReleased,
  gestureReported,
  livePageReported,
  timelineGestureLine,
  type TimelineGesture,
  type TimelineOutcome,
} from '../timeline-gesture.js'
import type { TimelineGestureReport } from '../timeline-gesture-report.js'
import type { LiveOpenReport } from '../live-open-report.js'

const T0 = 1_000_000
/** The page navigated 5 s before the gesture, and a message takes 10 ms to be read. */
const PAGE = T0 - 5_000
const WIRE = 10
const CONTEXT = { path: 'home', requested: 'auto', power: 'mains' } as const
const ICE = { local: 'host', remote: 'srflx', protocol: 'udp' } as const

type Change = (g: TimelineGesture) => TimelineGesture
type Body =
  | { step: 'taken' | 'held' }
  | { step: 'picture' | 'moving'; signal: 'frame' | 'next' | 'position' }
  | { step: 'released'; follow: { pictures: number; longestWaitMs: number | null; medianWaitMs: number | null } }
  | { step: 'ended'; reason: 'gap' | 'failed' | 'superseded' | 'pip' }

/** The page says `body` at `ms` after the gesture began; the app reads it `wait` later. */
const page = (ms: number, body: Body, wait = WIRE): Change => (g) => {
  const report: TimelineGestureReport = {
    type: 'timelineGesture', gesture: 'g1', deviceId: 7, pageMs: T0 + ms - PAGE, ...body,
  }
  return gestureReported(g, report, T0 + ms + wait)
}
const asked = (ms: number, what: 'still' | 'play' | 'live'): Change => (g) => gestureAsked(g, what, T0 + ms)
const released = (ms: number, by: 'finger' | 'settle' | 'idle' = 'finger'): Change => (g) => gestureReleased(g, T0 + ms, by)

const start = (kind: TimelineGesture['kind'], clock: TimelineGesture['clock']): TimelineGesture =>
  beginTimelineGesture({ id: 'g1', deviceId: 7, kind, origin: kind === 'live' ? null : 'timeline', clock, atMs: T0 })
const drag = (): TimelineGesture => start('drag', 'move')
const tap = (): TimelineGesture => start('tap', 'press')
const run = (from: TimelineGesture, ...changes: readonly Change[]): TimelineGesture => changes.reduce((g, change) => change(g), from)
const line = (g: TimelineGesture, outcome: TimelineOutcome, ms: number) => timelineGestureLine(g, outcome, CONTEXT, ICE, T0 + ms)

const NOTHING = { pictureMs: null, movingMs: null, liveMs: null, pictures: null, longestWaitMs: null, medianWaitMs: null, drawnBy: null }

describe('timelineGestureLine', () => {
  it('a drag: finger to picture, how far the picture trailed, finger up to moving', () => {
    const g = run(
      drag(),
      asked(0, 'still'),
      page(5, { step: 'taken' }),
      page(180, { step: 'picture', signal: 'frame' }),
      released(900),
      asked(900, 'play'),
      page(906, { step: 'released', follow: { pictures: 6, longestWaitMs: 210, medianWaitMs: 90 } }),
      page(1_400, { step: 'moving', signal: 'frame' }),
    )
    expect(gestureEnding(g)).toBe('moving')
    expect(line(g, 'moving', 1_410)).toEqual({
      deviceId: 7,
      gesture: 'drag',
      outcome: 'moving',
      origin: 'timeline',
      clock: 'move',
      releasedBy: 'finger',
      pictureMs: 190,
      movingMs: 510,
      liveMs: null,
      dragMs: 900,
      pictures: 6,
      longestWaitMs: 210,
      medianWaitMs: 90,
      drawnBy: 'frame',
      joinSlackMs: 15,
      pageAnswered: true,
      path: 'home',
      profileRequested: 'auto',
      profileServed: null,
      power: 'mains',
      iceLocal: 'host',
      iceRemote: 'srflx',
      iceProtocol: 'udp',
      totalMs: 1_410,
    })
  })

  it('a tap counts both times from the press', () => {
    const g = run(
      tap(),
      asked(0, 'play'),
      page(4, { step: 'taken' }, 0),
      page(300, { step: 'picture', signal: 'frame' }),
      page(420, { step: 'moving', signal: 'frame' }),
    )
    expect(line(g, 'moving', 430)).toMatchObject({
      gesture: 'tap', clock: 'press', pictureMs: 300, movingMs: 420, dragMs: null, pictures: null, releasedBy: null, totalMs: 420,
    })
  })

  it('a report read late moves no time: the page says when', () => {
    const g = run(
      tap(),
      asked(0, 'play'),
      page(4, { step: 'taken' }, 0),
      page(300, { step: 'picture', signal: 'frame' }, 5_000),
      page(420, { step: 'moving', signal: 'frame' }, 4_880),
    )
    expect(line(g, 'moving', 5_300)).toMatchObject({ pictureMs: 300, movingMs: 420, totalMs: 420, joinSlackMs: 4 })
  })

  it('a picture that came only after the finger left still counts from the first movement', () => {
    const g = run(
      drag(),
      asked(0, 'still'),
      page(5, { step: 'taken' }, 0),
      released(100),
      asked(100, 'play'),
      page(105, { step: 'released', follow: { pictures: 0, longestWaitMs: 95, medianWaitMs: null } }),
      page(500, { step: 'picture', signal: 'frame' }),
    )
    expect(gestureEnding(g)).toBeNull()
    expect(line(g, 'closed', 900)).toMatchObject({
      outcome: 'closed', pictureMs: 500, movingMs: null, pictures: 0, longestWaitMs: 95, medianWaitMs: null, totalMs: 900,
    })
  })

  it.each([
    ['held', { step: 'held' }],
    ['gap', { step: 'ended', reason: 'gap' }],
    ['failed', { step: 'ended', reason: 'failed' }],
    ['superseded', { step: 'ended', reason: 'superseded' }],
    ['pip', { step: 'ended', reason: 'pip' }],
  ] as const)('the page ending it as %s is that outcome, with no moving time', (outcome, body) => {
    const g = run(tap(), asked(0, 'play'), page(4, { step: 'taken' }, 0), page(200, body))
    expect(gestureEnding(g)).toBe(outcome)
    expect(line(g, outcome, 210)).toMatchObject({ outcome, movingMs: null })
  })

  it('a drag the player was never told to play from (a range is being drawn) is held on its picture', () => {
    const shown = run(drag(), asked(0, 'still'), page(120, { step: 'picture', signal: 'frame' }))
    expect(gestureEnding(shown)).toBeNull()
    expect(gestureEnding(run(shown, released(500)))).toBe('held')
    const late = run(drag(), asked(0, 'still'), released(80))
    expect(gestureEnding(late)).toBeNull()
    expect(gestureEnding(run(late, page(300, { step: 'picture', signal: 'frame' })))).toBe('held')
  })

  it('a tap that only asked for a still is held on its picture', () => {
    expect(gestureEnding(run(tap(), asked(0, 'still'), page(90, { step: 'picture', signal: 'next' })))).toBe('held')
  })

  it('a page that never answered leaves every measure empty', () => {
    expect(line(run(drag(), asked(0, 'still'), released(700)), 'closed', 2_000)).toMatchObject({
      ...NOTHING, pageAnswered: false, joinSlackMs: null, dragMs: 700, totalMs: 2_000,
    })
  })

  it('a clock stepped between the app and the page gives no time, never a wrong one', () => {
    const g = run(
      tap(),
      asked(0, 'play'),
      page(4, { step: 'taken' }, 0),
      page(300, { step: 'picture', signal: 'frame' }, -60_000),
      page(420, { step: 'moving', signal: 'frame' }, -60_000),
    )
    expect(line(g, 'moving', 500)).toMatchObject({ outcome: 'moving', pictureMs: null, movingMs: null })
  })

  it('a report of another gesture or another camera changes nothing', () => {
    const g = run(tap(), asked(0, 'play'))
    const report: TimelineGestureReport = { type: 'timelineGesture', gesture: 'g0', deviceId: 7, pageMs: 9_000, step: 'moving', signal: 'frame' }
    expect(gestureReported(g, report, T0 + 50)).toBe(g)
    expect(gestureReported(g, { ...report, gesture: 'g1', deviceId: 8 }, T0 + 50)).toBe(g)
  })
})

describe('back to live', () => {
  const open = (startMs: number, pageMs: number, body: { step: 'ready' | 'connected' } | { step: 'drawn' }): Change => (g) => {
    const base = { type: 'liveOpen', deviceId: 7, pageMs } as const
    const report: LiveOpenReport =
      body.step === 'drawn' ? { ...base, step: 'drawn', signal: 'frame', served: 'mid' } : { ...base, step: body.step }
    return livePageReported(g, report, T0 + startMs + pageMs)
  }

  it('press to the first live frame of the page that the press opened', () => {
    const g = run(start('live', 'press'), asked(1, 'live'), open(40, 200, { step: 'ready' }), open(40, 900, { step: 'drawn' }))
    expect(gestureEnding(g)).toBe('live')
    expect(line(g, 'live', 945)).toMatchObject({
      gesture: 'live', outcome: 'live', origin: null, clock: 'press', liveMs: 940, pictureMs: null, movingMs: null,
      drawnBy: 'frame', profileServed: 'mid', pageAnswered: true, totalMs: 940,
    })
  })

  it('the page being left cannot end it', () => {
    const g = run(start('live', 'press'), asked(1, 'live'), open(-3_000, 3_050, { step: 'ready' }), open(-3_000, 3_200, { step: 'drawn' }))
    expect(gestureEnding(g)).toBeNull()
    expect(run(start('live', 'press'), open(-3_000, 3_200, { step: 'drawn' })).drawnBy).toBeNull()
  })

  it('a live report is not a picture of a drag', () => {
    const g = run(drag(), asked(0, 'still'))
    expect(livePageReported(g, { type: 'liveOpen', deviceId: 7, pageMs: 10, step: 'connected' }, T0 + 60)).toBe(g)
  })
})
