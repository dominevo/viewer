/**
 * planning#1368 — what the page says about one timeline gesture. Driven by the wire messages, the hub's answers and the
 * frames the video draws, in the orders they really come in.
 */
import { beforeEach, describe, expect, it } from 'vitest'

import type { TimelineGestureReport } from '../../../../src/live/timeline-gesture-report.js'
import { TimelineGestureWatch, type GestureVideo } from '../timeline-gesture-watch.js'

let now = 0
let posted: TimelineGestureReport[] = []
let pip = false
let video: ReturnType<typeof fakeVideo>
let watch: TimelineGestureWatch

function fakeVideo(callback = true) {
  let pending: ((now: number, metadata?: { readonly rtpTimestamp?: number }) => void) | null = null
  let asked = 0
  const surface: GestureVideo = callback
    ? {
        requestVideoFrameCallback: (cb) => {
          asked += 1
          pending = cb
          return asked
        },
        cancelVideoFrameCallback: () => {
          pending = null
        },
      }
    : {}
  return {
    surface,
    watched: () => pending !== null,
    draw: (rtpTimestamp?: number) => {
      const cb = pending
      pending = null
      cb?.(0, rtpTimestamp === undefined ? {} : { rtpTimestamp })
    },
  }
}

const at = (ms: number): void => {
  now = ms
}
const steps = (): string[] => posted.map((r) => r.step)
const said = (step: string): TimelineGestureReport | undefined => posted.find((r) => r.step === step)
const make = (callback = true): void => {
  video = fakeVideo(callback)
  watch = new TimelineGestureWatch({
    deviceId: 7,
    pageNow: () => now,
    inPip: () => pip,
    post: (report) => posted.push(report),
  })
  watch.video(video.surface)
}
/** The hub answers a seek: it starts over, plays, and names the frame it was asked for. */
const land = (stamp: number | null, state: 'playing' | 'paused' = 'playing'): void => {
  watch.state('loading')
  watch.state(state)
  watch.position(stamp, false)
}

beforeEach(() => {
  now = 0
  posted = []
  pip = false
  make()
})

describe('a drag', () => {
  it('names the first picture of the place, how it followed, and the first moving frame', () => {
    at(100)
    watch.announce('g1')
    watch.wire('setProfile')
    watch.wire('scrubStart')
    watch.wire('scrubTo')
    // The live tail still arriving is not the place.
    at(120)
    video.draw(900)
    at(200)
    watch.position(1_000, true)
    at(210)
    video.draw(1_000)
    at(220)
    watch.wire('scrubTo')
    watch.wire('scrubTo')
    at(280)
    watch.position(1_100, true)
    at(290)
    video.draw(1_100)
    at(300)
    watch.wire('scrubTo')
    at(420)
    watch.announce('g1')
    watch.wire('playRecorded')
    // The last still, drawn while the seek is on its way, is the drag's and not the landing.
    at(430)
    video.draw(1_200)
    at(500)
    land(2_000)
    at(510)
    video.draw(1_950)
    at(520)
    video.draw(2_000)
    at(560)
    video.draw(2_040)

    expect(posted).toEqual([
      { type: 'timelineGesture', gesture: 'g1', deviceId: 7, pageMs: 100, step: 'taken' },
      { type: 'timelineGesture', gesture: 'g1', deviceId: 7, pageMs: 210, step: 'picture', signal: 'frame' },
      {
        type: 'timelineGesture', gesture: 'g1', deviceId: 7, pageMs: 420, step: 'released',
        // Waits of 110 and 70, and the one still open since 300.
        follow: { pictures: 2, longestWaitMs: 120, medianWaitMs: 90 },
      },
      { type: 'timelineGesture', gesture: 'g1', deviceId: 7, pageMs: 560, step: 'moving', signal: 'frame' },
    ])
    expect(video.watched()).toBe(false)
  })

  it('a frame drawn just before the hub named it is still that picture, at the time it was drawn', () => {
    watch.announce('g1')
    watch.wire('scrubStart')
    watch.wire('scrubTo')
    at(80)
    video.draw(1_000)
    at(95)
    watch.position(1_000, true)
    expect(said('picture')).toMatchObject({ pageMs: 80, signal: 'frame' })
  })

  it('a movement inside the frame already shown waits for nothing', () => {
    watch.announce('g1')
    watch.wire('scrubStart')
    watch.wire('scrubTo')
    at(50)
    watch.position(1_000, true)
    video.draw(1_000)
    at(60)
    watch.wire('scrubTo')
    at(70)
    watch.position(null, false)
    at(900)
    watch.wire('playRecorded')
    expect(said('released')).toMatchObject({ follow: { pictures: 1, longestWaitMs: 50, medianWaitMs: 50 } })
  })

  it('a drag with no picture says none came, and how long the finger waited', () => {
    watch.announce('g1')
    watch.wire('scrubStart')
    watch.wire('scrubTo')
    at(300)
    watch.wire('playRecorded')
    expect(said('released')).toMatchObject({ follow: { pictures: 0, longestWaitMs: 300, medianWaitMs: null } })
    at(700)
    land(2_000)
    at(710)
    video.draw(2_000)
    expect(said('picture')).toMatchObject({ pageMs: 710 })
  })

  it('stamps that wrap around the 32-bit clock still count as later', () => {
    watch.announce('g1')
    watch.wire('scrubStart')
    watch.wire('scrubTo')
    watch.position(0xffff_fff0, true)
    at(30)
    video.draw(16)
    expect(said('picture')).toMatchObject({ pageMs: 30 })
  })
})

it('a drag that finds the player still showing stills (the one before asked for no playback) is a drag all the same', () => {
  watch.announce('g1')
  // The session is in its scrub already, so no `scrubStart` leaves.
  watch.wire('scrubTo')
  watch.position(1_000, true)
  video.draw(1_000)
  watch.wire('playRecorded')
  expect(steps()).toEqual(['taken', 'picture', 'released'])
})

describe('a tap', () => {
  it('the tail of what was on screen is neither the picture nor the movement', () => {
    watch.announce('g2')
    watch.wire('playRecorded')
    at(10)
    video.draw(500)
    video.draw(540)
    expect(steps()).toEqual(['taken'])
    at(200)
    land(3_000)
    at(210)
    video.draw(3_000)
    at(250)
    video.draw(3_040)
    expect(steps()).toEqual(['taken', 'picture', 'moving'])
    expect(said('moving')).toMatchObject({ pageMs: 250 })
  })

  it('the answer to an EARLIER seek is not the landing of this one', () => {
    watch.wire('playRecorded')
    at(20)
    watch.announce('g2')
    watch.wire('playRecorded')
    at(60)
    land(1_000)
    video.draw(1_000)
    video.draw(1_040)
    expect(steps()).toEqual(['taken'])
    at(300)
    land(3_000)
    at(310)
    video.draw(3_000)
    video.draw(3_040)
    expect(said('picture')).toMatchObject({ pageMs: 310 })
    expect(steps().at(-1)).toBe('moving')
  })

  it('an earlier seek whose answer never came does not hold this one for ever', () => {
    watch.wire('playRecorded')
    at(6_000)
    watch.announce('g2')
    watch.wire('playRecorded')
    at(6_100)
    land(3_000)
    video.draw(3_000)
    video.draw(3_040)
    expect(steps()).toEqual(['taken', 'picture', 'moving'])
  })

  it('the climb to a better profile is the same gesture, and starts its movement over', () => {
    watch.announce('g2')
    watch.wire('playRecorded')
    at(100)
    land(3_000)
    video.draw(3_000)
    watch.wire('playRecorded')
    at(150)
    watch.state('loading')
    video.draw(3_040)
    expect(steps()).toEqual(['taken', 'picture'])
    at(300)
    watch.state('playing')
    watch.position(9_000, false)
    video.draw(9_000)
    at(340)
    video.draw(9_040)
    expect(said('moving')).toMatchObject({ pageMs: 340 })
    expect(steps().filter((s) => s === 'picture')).toHaveLength(1)
  })

  it('landing on a paused player is held, never moving', () => {
    watch.announce('g2')
    watch.wire('playRecorded')
    land(3_000, 'paused')
    at(40)
    video.draw(3_000)
    expect(steps()).toEqual(['taken', 'picture', 'held'])
  })

  it.each([
    ['before the frame is drawn', false],
    ['after it', true],
  ])('a pause that comes %s is held too', (_when, drawnFirst) => {
    watch.announce('g2')
    watch.wire('playRecorded')
    land(3_000)
    if (drawnFirst) video.draw(3_000)
    watch.state('paused')
    if (!drawnFirst) video.draw(3_000)
    expect(steps()).toEqual(['taken', 'picture', 'held'])
  })

  it.each([
    ['gap', 'gap'],
    ['ended', 'gap'],
    ['error', 'failed'],
  ] as const)('the hub answering %s ends it as %s', (state, reason) => {
    watch.announce('g2')
    watch.wire('playRecorded')
    watch.state('loading')
    watch.state(state)
    expect(posted.at(-1)).toMatchObject({ step: 'ended', reason })
    expect(video.watched()).toBe(false)
  })

  it('a gap answering the seek before this one says nothing about this one', () => {
    watch.wire('playRecorded')
    watch.announce('g2')
    watch.wire('playRecorded')
    watch.state('loading')
    watch.state('gap')
    expect(steps()).toEqual(['taken'])
  })
})

describe('what a player cannot say', () => {
  it('a hub that stamps nothing: the next frame drawn, and it says so', () => {
    watch.announce('g2')
    watch.wire('playRecorded')
    video.draw(500)
    at(100)
    land(null)
    at(110)
    video.draw(3_000)
    at(150)
    video.draw(3_040)
    expect(said('picture')).toMatchObject({ pageMs: 110, signal: 'next' })
    expect(said('moving')).toMatchObject({ pageMs: 150, signal: 'next' })
  })

  it('a browser that does not stamp its frames: the same', () => {
    watch.announce('g1')
    watch.wire('scrubStart')
    watch.wire('scrubTo')
    video.draw()
    at(50)
    watch.position(1_000, true)
    at(60)
    video.draw()
    expect(said('picture')).toMatchObject({ pageMs: 60, signal: 'next' })
  })

  it('no frame callback: the hub answer, and it says so', () => {
    make(false)
    watch.announce('g1')
    watch.wire('scrubStart')
    watch.wire('scrubTo')
    at(50)
    watch.position(1_000, true)
    at(90)
    watch.wire('playRecorded')
    at(200)
    land(3_000)
    expect(said('picture')).toMatchObject({ pageMs: 50, signal: 'position' })
    expect(said('moving')).toMatchObject({ pageMs: 200, signal: 'position' })
  })
})

describe('gestures that do not finish', () => {
  it('a second gesture starts from nothing', () => {
    watch.announce('g1')
    watch.wire('scrubStart')
    watch.wire('scrubTo')
    watch.position(1_000, true)
    at(100)
    watch.announce('g2')
    watch.wire('scrubStart')
    watch.wire('scrubTo')
    video.draw(1_000)
    expect(posted.filter((r) => r.gesture === 'g2').map((r) => r.step)).toEqual(['taken'])
    at(140)
    watch.position(1_200, true)
    video.draw(1_200)
    expect(posted.at(-1)).toMatchObject({ gesture: 'g2', step: 'picture', pageMs: 140 })
  })

  it.each(['goLive', 'stepFrame', 'playClip'])('%s takes the player elsewhere', (t) => {
    watch.announce('g2')
    watch.wire('playRecorded')
    watch.wire(t)
    expect(posted.at(-1)).toMatchObject({ step: 'ended', reason: 'superseded' })
  })

  it('a speed change, a warm-up and a credit do not', () => {
    watch.announce('g2')
    watch.wire('playRecorded')
    for (const t of ['setRate', 'warm', 'scrubAck', 'setProfile']) watch.wire(t)
    expect(steps()).toEqual(['taken'])
  })

  it('no session to ask, or a new one that never heard of it, is a failure', () => {
    watch.announce('g1')
    watch.failed()
    expect(posted.at(-1)).toMatchObject({ step: 'ended', reason: 'failed' })
    watch.announce('g2')
    watch.reconnected(false)
    expect(posted.at(-1)).toMatchObject({ gesture: 'g2', step: 'ended', reason: 'failed' })
  })

  it('a new connection that takes the held move over finishes it, and owes no older answer', () => {
    watch.wire('playRecorded')
    watch.announce('g1')
    watch.reconnected(true)
    watch.wire('playRecorded')
    land(3_000)
    video.draw(3_000)
    video.draw(3_040)
    expect(steps()).toEqual(['taken', 'picture', 'moving'])
  })

  it('a picture in the small window is not a picture here', () => {
    pip = true
    watch.announce('g1')
    expect(posted).toMatchObject([{ step: 'taken' }, { step: 'ended', reason: 'pip' }])
    pip = false
    watch.announce('g2')
    watch.wire('playRecorded')
    land(3_000)
    pip = true
    video.draw(3_000)
    expect(posted.at(-1)).toMatchObject({ gesture: 'g2', step: 'ended', reason: 'pip' })
  })

  it('the host closing it stops the watching and says nothing', () => {
    watch.announce('g1')
    watch.wire('scrubStart')
    expect(video.watched()).toBe(true)
    watch.announce(null)
    expect(video.watched()).toBe(false)
    expect(steps()).toEqual(['taken'])
  })
})

it('a video element replaced under the gesture is followed, and the old one left alone', () => {
  watch.announce('g2')
  watch.wire('playRecorded')
  const old = video
  video = fakeVideo()
  watch.video(video.surface)
  expect(old.watched()).toBe(false)
  land(3_000)
  video.draw(3_000)
  expect(said('picture')).toBeDefined()
  watch.video(null)
  expect(video.watched()).toBe(false)
})

it('with no gesture announced it posts nothing and asks for no frame', () => {
  watch.wire('scrubStart')
  watch.wire('scrubTo')
  watch.position(1_000, true)
  watch.wire('playRecorded')
  land(2_000)
  watch.failed()
  expect(posted).toEqual([])
  expect(video.watched()).toBe(false)
})
