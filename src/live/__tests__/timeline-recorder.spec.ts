/**
 * planning#1368 — which gesture a player command and a page report belong to. The commands reach the recorder the way
 * the screen makes them: a call from the timeline, and inside it the player being told.
 */
import { beforeEach, describe, expect, it } from 'vitest'

import type { LiveOpenReport } from '../live-open-report.js'
import type { TimelineGestureReport } from '../timeline-gesture-report.js'
import { withTimelineHand } from '../timeline-hand.js'
import { TimelineRecorder, type TimelineLine } from '../timeline-recorder.js'

const T0 = 2_000_000
const PAGE = T0 - 5_000

let now = T0
let lines: TimelineLine[] = []
let told: (string | null)[] = []
let enabled = true
let recorder: TimelineRecorder

const at = (ms: number): void => {
  now = T0 + ms
}
beforeEach(() => {
  now = T0
  lines = []
  told = []
  enabled = true
  recorder = new TimelineRecorder({
    now: () => now,
    enabled: () => enabled,
    write: (line) => lines.push(line),
  })
  recorder.follow({
    deviceId: 7,
    context: () => ({ path: 'away', requested: 'high', power: 'battery' }),
    stopPage: () => told.push(null),
  })
})

/** What the sink does: names the gesture to the player there is. */
const tell = (what: 'still' | 'play' | 'live', player = true) => (): void => {
  const id = recorder.sent(what, player)
  if (id !== null) told.push(id)
}
const nothing = (): void => undefined
const lastId = (): string => {
  const id = told.filter((t) => t !== null).at(-1)
  if (id === undefined || id === null) throw new Error('no gesture was named')
  return id
}
type Body =
  | { step: 'taken' | 'held' }
  | { step: 'picture' | 'moving'; signal: 'frame' }
  | { step: 'ended'; reason: 'gap' }
const page = (body: Body, id = lastId()): void => {
  const report: TimelineGestureReport = { type: 'timelineGesture', gesture: id, deviceId: 7, pageMs: now - PAGE, ...body }
  recorder.pageReported(report)
}
const open = (step: 'ready' | 'connected' | 'drawn' | 'path', pageMs: number): void => {
  const base = { type: 'liveOpen', deviceId: 7, pageMs } as const
  const report: LiveOpenReport =
    step === 'drawn'
      ? { ...base, step, signal: 'frame', served: 'low' }
      : step === 'path'
        ? { ...base, step, ice: { local: 'relay', remote: 'host', protocol: 'tcp' } }
        : { ...base, step }
  recorder.openReported(report)
}

describe('a drag', () => {
  it('is one gesture from the first movement to the moving picture, under one name', () => {
    recorder.drag('timeline', tell('still'))
    at(5)
    page({ step: 'taken' })
    at(150)
    page({ step: 'picture', signal: 'frame' })
    at(980)
    withTimelineHand({ by: 'finger', atMs: T0 + 900 }, () => recorder.release(tell('play')))
    expect(lines).toEqual([])
    at(1_400)
    page({ step: 'moving', signal: 'frame' })
    expect(told).toEqual([lastId(), lastId()])
    expect(lines).toMatchObject([
      { gesture: 'drag', origin: 'timeline', outcome: 'moving', releasedBy: 'finger', dragMs: 900, pictureMs: 150, movingMs: 500, path: 'away', power: 'battery', profileRequested: 'high' },
    ])
  })

  it.each([['own', false], ['ready', true]] as const)('on the %s page says so', (where, warmPage) => {
    recorder.pageIs(where)
    recorder.drag('timeline', tell('still'))
    recorder.release(tell('play'))
    page({ step: 'moving', signal: 'frame' })
    expect(lines).toMatchObject([{ outcome: 'moving', warmPage }])
  })

  it.each(['settle', 'idle'] as const)('a release by %s says so', (by) => {
    recorder.drag('timeline', tell('still'))
    withTimelineHand({ by, atMs: T0 + 300 }, () => recorder.release(tell('play')))
    page({ step: 'moving', signal: 'frame' })
    expect(lines).toMatchObject([{ releasedBy: by, dragMs: 300 }])
  })

  it('a release straight from the strip is the finger, now', () => {
    recorder.drag('heatmap', tell('still'))
    at(400)
    recorder.release(tell('play'))
    page({ step: 'ended', reason: 'gap' })
    expect(lines).toMatchObject([{ origin: 'heatmap', releasedBy: 'finger', dragMs: 400, outcome: 'gap', movingMs: null }])
  })

  it('a second drag closes the first and takes none of its reports', () => {
    recorder.drag('timeline', tell('still'))
    const first = lastId()
    at(200)
    recorder.release(tell('play'))
    at(300)
    recorder.drag('timeline', tell('still'))
    at(350)
    page({ step: 'moving', signal: 'frame' }, first)
    expect(lines).toMatchObject([{ outcome: 'superseded', totalMs: 300, movingMs: null }])
    at(700)
    page({ step: 'picture', signal: 'frame' })
    at(800)
    recorder.release(tell('play'))
    page({ step: 'moving', signal: 'frame' })
    expect(lines).toHaveLength(2)
    expect(lines[1]).toMatchObject({ outcome: 'moving', pictureMs: 400, dragMs: 500 })
  })

  it('drawing a range asks for no playback: held on the picture', () => {
    recorder.drag('timeline', tell('still'))
    at(100)
    recorder.release(nothing)
    expect(lines).toEqual([])
    at(180)
    page({ step: 'picture', signal: 'frame' })
    expect(lines).toMatchObject([{ outcome: 'held', pictureMs: 180, movingMs: null }])
    expect(told.at(-1)).toBeNull()
  })

  it('under the live lock the player hears nothing, and that is the outcome', () => {
    recorder.drag('timeline', nothing)
    at(500)
    recorder.release(nothing)
    expect(lines).toMatchObject([{ outcome: 'ignored', pictureMs: null, totalMs: 500 }])
  })

  it('with no player there is none to measure', () => {
    recorder.drag('timeline', tell('still', false))
    recorder.release(tell('play', false))
    expect(lines).toMatchObject([{ outcome: 'noPlayer' }])
  })
})

describe('a tap', () => {
  it('counts from the press', () => {
    recorder.tap('cluster', tell('play'))
    at(420)
    page({ step: 'moving', signal: 'frame' })
    expect(lines).toMatchObject([{ gesture: 'tap', origin: 'cluster', clock: 'press', outcome: 'moving', movingMs: 420, dragMs: null }])
  })

  it('the repeat of a seek just made asks for nothing', () => {
    recorder.tap('timeline', nothing)
    expect(lines).toMatchObject([{ gesture: 'tap', outcome: 'ignored' }])
  })

  it('a command nobody made on the timeline (a jump button) ends it', () => {
    recorder.tap('timeline', tell('play'))
    at(80)
    expect(recorder.sent('play', true)).toBeNull()
    expect(lines).toMatchObject([{ outcome: 'superseded', totalMs: 80 }])
    expect(told.at(-1)).toBeNull()
  })

  it("the app's own seek is no gesture, and ends the one before it", () => {
    recorder.tap('timeline', tell('play'))
    withTimelineHand({ by: 'app', atMs: now }, () => recorder.tap('cluster', tell('play')))
    expect(lines).toMatchObject([{ origin: 'timeline', outcome: 'superseded' }])
    recorder.end('closed')
    expect(lines).toHaveLength(1)
  })

  it('a page that starts over under it has lost it', () => {
    recorder.tap('timeline', tell('play'))
    at(900)
    open('ready', 200)
    expect(lines).toMatchObject([{ outcome: 'failed' }])
  })
})

describe('back to live', () => {
  it('ends a gesture that was still waiting, and counts to the picture of the new page', () => {
    open('path', 10)
    recorder.drag('timeline', tell('still'))
    at(500)
    withTimelineHand({ by: 'edge', atMs: T0 + 500 }, () => recorder.goLive(tell('live')))
    expect(lines).toMatchObject([{ gesture: 'drag', outcome: 'wentLive', iceLocal: 'relay' }])
    at(700)
    open('ready', 100)
    at(1_000)
    open('path', 400)
    at(1_300)
    open('drawn', 700)
    expect(lines[1]).toMatchObject({
      gesture: 'live', clock: 'edge', outcome: 'live', liveMs: 800, drawnBy: 'frame', profileServed: 'low', iceLocal: 'relay', iceProtocol: 'tcp',
    })
  })

  it('a reconnect inside the same page forgets the old path and takes the new one', () => {
    open('path', 10)
    recorder.playerState('connecting')
    recorder.tap('cluster', tell('play'))
    page({ step: 'ended', reason: 'gap' })
    open('path', 900)
    recorder.tap('cluster', tell('play'))
    page({ step: 'ended', reason: 'gap' })
    expect(lines).toMatchObject([{ iceLocal: null }, { iceLocal: 'relay' }])
  })

  it('the button counts from the press, and the page being left cannot end it', () => {
    recorder.goLive(tell('live'))
    at(100)
    open('drawn', 5_100)
    recorder.playerState('playing')
    expect(lines).toEqual([])
    recorder.end('closed')
    expect(lines).toMatchObject([{ gesture: 'live', clock: 'press', outcome: 'closed', liveMs: null }])
  })

  it('an older page that reports nothing ends it at `playing`, with no time claimed', () => {
    recorder.goLive(tell('live'))
    recorder.playerState('connecting')
    at(900)
    recorder.playerState('playing')
    expect(lines).toMatchObject([{ outcome: 'live', liveMs: null, drawnBy: 'state', totalMs: 900 }])
  })

  it('a camera held on its poster is not woken, so there is nothing to wait for', () => {
    recorder.goLive(tell('live', false))
    expect(lines).toMatchObject([{ gesture: 'live', outcome: 'noPlayer' }])
  })

  it('already live and locked: nothing asked', () => {
    recorder.goLive(nothing)
    expect(lines).toMatchObject([{ gesture: 'live', outcome: 'ignored' }])
  })

  it('a live that comes with nobody asking (the small window) is not a gesture', () => {
    expect(recorder.sent('live', true)).toBeNull()
    open('ready', 0)
    open('drawn', 100)
    expect(lines).toEqual([])
  })
})

describe('how a gesture is cut short', () => {
  it.each(['closed', 'backgrounded', 'pip'] as const)('%s is written once, and the page is told', (reason) => {
    recorder.tap('timeline', tell('play'))
    at(250)
    recorder.end(reason)
    recorder.end('closed')
    page({ step: 'moving', signal: 'frame' }, lastId())
    expect(lines).toMatchObject([{ outcome: reason, totalMs: 250 }])
    expect(told.at(-1)).toBeNull()
  })

  it('left, or tried again, after the player had failed is a failure', () => {
    recorder.tap('timeline', tell('play'))
    recorder.playerState('error')
    recorder.tap('timeline', tell('play'))
    recorder.end('closed')
    expect(lines.map((l) => l.outcome)).toEqual(['failed', 'closed'])
  })
})

it('with its lines not shipped it measures nothing and names nothing to the page', () => {
  enabled = false
  let ran = 0
  const count = (): void => {
    ran += 1
    tell('play')()
  }
  recorder.drag('timeline', count)
  recorder.release(count)
  recorder.tap('timeline', count)
  recorder.goLive(count)
  recorder.end('closed')
  expect(ran).toBe(4)
  expect(lines).toEqual([])
  expect(told).toEqual([])
})
