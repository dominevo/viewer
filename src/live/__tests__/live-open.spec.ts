/** One opening, folded from what happened and when, to the line that says it (planning#1652). */
import { describe, expect, it } from 'vitest'

import {
  beginLiveOpen,
  hasPicture,
  liveOpenLine,
  openFailed,
  pageLoaded,
  pageLoadFailed,
  pageReported,
  pageRetried,
  pageStarted,
  playingWithoutReport,
  type LiveOpenContext,
  type LiveOpening,
} from '../live-open.js'
import { LIVE_OPEN_MESSAGE, type LiveOpenReport } from '../live-open-report.js'

const TAP = 1_000_000
const CONTEXT: LiveOpenContext = { path: 'away', requested: 'auto', power: 'mains' }
const base = { type: LIVE_OPEN_MESSAGE, deviceId: 7 } as const
const ready = (pageMs: number): LiveOpenReport => ({ ...base, step: 'ready', pageMs })
const connected = (pageMs: number): LiveOpenReport => ({ ...base, step: 'connected', pageMs })
const drawn = (pageMs: number): LiveOpenReport => ({ ...base, step: 'drawn', pageMs, signal: 'frame', served: 'mid' })
const path = (pageMs: number): LiveOpenReport => ({
  ...base,
  step: 'path',
  pageMs,
  ice: { local: 'srflx', remote: 'relay', protocol: 'udp' },
})

const tapped = (): LiveOpening =>
  beginLiveOpen({ deviceId: 7, intent: { deviceId: 7, origin: 'list', atMs: TAP }, view: 'live', nowMs: TAP + 100 })

describe('an ordinary opening', () => {
  it('says every phase from the press, on the host clock', () => {
    // The page's own clock starts 200 ms after the press; its messages take 10 ms, one of them 500 ms.
    const start = TAP + 200
    let o = pageStarted(tapped())
    o = pageReported(o, ready(400), start + 410)
    o = pageLoaded(o, TAP + 700, 'sure')
    o = pageReported(o, connected(900), start + 910)
    o = pageReported(o, path(910), start + 920)
    expect(hasPicture(o)).toBe(false)
    o = pageReported(o, drawn(1_300), start + 1_800)
    expect(hasPicture(o)).toBe(true)
    expect(liveOpenLine(o, 'closed', CONTEXT, TAP + 2_000)).toEqual({
      deviceId: 7,
      outcome: 'playing',
      origin: 'list',
      clock: 'tap',
      view: 'live',
      hostMountedMs: 100,
      pageLoadedMs: 700,
      warmPage: false,
      connectedMs: 1_110,
      drawnMs: 1_510,
      shownMs: null,
      totalMs: 1_510,
      drawnBy: 'frame',
      path: 'away',
      iceLocal: 'srflx',
      iceRemote: 'relay',
      iceProtocol: 'udp',
      profileRequested: 'auto',
      profileServed: 'mid',
      power: 'mains',
      retries: 0,
      transport: 'webrtc',
      fallback: null,
      failures: 0,
      lastFailure: null,
      codec: null,
      codecPath: null,
      reduced: null,
      carrier: null,
      warmConnection: null,
      attach: null,
      waitedFor: null,
      mediaSource: null,
      channelOfferMs: null,
      channelAnswerMs: null,
      channelOpenMs: null,
    })
  })

  it('does not change what it was given', () => {
    const o = Object.freeze(tapped())
    pageReported(pageRetried(pageLoaded(o, TAP + 1, 'sure')), drawn(1), TAP + 2)
    expect(o).toEqual(tapped())
  })
})

describe('phases nobody measured', () => {
  it('are null, never 0, on an opening closed at once', () => {
    const line = liveOpenLine(tapped(), 'closed', { path: null, requested: null, power: null }, TAP + 350)
    expect(line).toMatchObject({
      outcome: 'closed',
      totalMs: 350,
      pageLoadedMs: null,
      connectedMs: null,
      drawnMs: null,
      drawnBy: null,
      path: null,
      iceLocal: null,
      iceRemote: null,
      iceProtocol: null,
      profileRequested: null,
      profileServed: null,
      power: null,
    })
  })

  it('with no known press, times start at the mount and the line says so', () => {
    const o = beginLiveOpen({ deviceId: 7, intent: null, view: 'live', nowMs: TAP })
    expect(liveOpenLine(o, 'closed', CONTEXT, TAP + 5)).toMatchObject({
      origin: 'unknown',
      clock: 'mount',
      hostMountedMs: null,
      totalMs: 5,
    })
  })

  it('a link is timed from its arrival, not from a press', () => {
    const o = beginLiveOpen({ deviceId: 7, intent: { deviceId: 7, origin: 'link', atMs: TAP }, view: 'live', nowMs: TAP })
    expect(o.clock).toBe('received')
  })
})

describe('how an opening ends without a picture', () => {
  it('failed when the player reported an error, closed otherwise, backgrounded either way', () => {
    const outcome = (o: LiveOpening, end: 'closed' | 'backgrounded'): string => liveOpenLine(o, end, CONTEXT, TAP).outcome
    expect(outcome(tapped(), 'closed')).toBe('closed')
    expect(outcome(openFailed(tapped()), 'closed')).toBe('failed')
    expect(outcome(openFailed(tapped()), 'backgrounded')).toBe('backgrounded')
  })
})

describe('a rebuilt page', () => {
  it('keeps the press, counts the retry and forgets what the old document measured', () => {
    let o = pageReported(pageLoaded(tapped(), TAP + 600, 'sure'), connected(500), TAP + 700)
    o = pageRetried(o)
    expect(o).toMatchObject({ retries: 1, pageLoadedMs: null, connectedMs: null, pageStartMs: null })
    o = pageReported(o, ready(0), TAP + 5_000)
    // The new document's clock restarts: 300 ms into it is not 300 ms into the old one.
    o = pageReported(o, drawn(300), TAP + 5_300)
    expect(liveOpenLine(o, 'closed', CONTEXT, TAP + 9_000)).toMatchObject({ outcome: 'playing', drawnMs: 5_300, retries: 1 })
  })
})

describe('the document a retry replaced', () => {
  it('cannot place, connect or end the opening of the new one', () => {
    let o = pageReported(tapped(), ready(100), TAP + 200)
    o = pageRetried(o)
    // Still talking: 15 s into the OLD page.
    o = pageReported(o, connected(15_000), TAP + 15_200)
    o = pageReported(o, path(15_000), TAP + 15_200)
    o = pageReported(o, drawn(15_010), TAP + 15_210)
    expect(hasPicture(o)).toBe(false)
    o = pageReported(o, ready(200), TAP + 15_600)
    expect(o).toMatchObject({ connectedMs: null, ice: { local: null } })
    o = pageReported(o, drawn(1_600), TAP + 17_000)
    expect(liveOpenLine(o, 'closed', CONTEXT, TAP + 17_000).drawnMs).toBe(17_000)
  })

  it('a page that says ready again starts afresh, even when the host saw no reload', () => {
    let o = pageReported(tapped(), ready(9_000), TAP + 9_100)
    o = pageReported(o, connected(9_500), TAP + 9_600)
    o = pageReported(o, ready(100), TAP + 12_000)
    expect(o).toMatchObject({ connectedMs: null, pageStartMs: TAP + 11_900 })
  })
})

describe('a load that brought no page', () => {
  it('is null when the surface said it failed, and until the page speaks when the surface cannot tell', () => {
    const shown = (o: LiveOpening): number | null => liveOpenLine(o, 'closed', CONTEXT, TAP + 900).pageLoadedMs
    expect(shown(pageLoaded(pageLoadFailed(tapped()), TAP + 500, 'sure'))).toBeNull()
    const unsure = pageLoaded(tapped(), TAP + 500, 'unsure')
    expect(shown(unsure)).toBeNull()
    expect(shown(pageReported(unsure, ready(10), TAP + 600))).toBe(500)
    expect(shown(playingWithoutReport(unsure))).toBe(500)
    expect(shown(pageLoaded(pageStarted(pageLoadFailed(tapped())), TAP + 800, 'sure'))).toBe(800)
  })
})

describe('what may end an opening', () => {
  it('a report about another camera changes nothing', () => {
    const o = tapped()
    expect(pageReported(o, { ...drawn(10), deviceId: 8 }, TAP + 10)).toBe(o)
  })

  it('`playing` is not a picture for a page that reports the picture', () => {
    const o = pageReported(tapped(), ready(1), TAP + 200)
    expect(hasPicture(playingWithoutReport(o))).toBe(false)
  })

  it('an older page ends at `playing`, with no drawn time claimed', () => {
    const o = playingWithoutReport(tapped())
    expect(liveOpenLine(o, 'closed', CONTEXT, TAP + 800)).toMatchObject({
      outcome: 'playing',
      drawnBy: 'state',
      drawnMs: null,
      totalMs: 800,
    })
  })
})

describe('over the media connection', () => {
  const HOW = {
    codec: 'h265',
    codecPath: 'as-is',
    reduced: null,
    carrier: 'websocket',
    warmConnection: true,
    attach: 'current-gop',
    waitedFor: null,
    mediaSource: 'managed',
    channelOfferMs: null,
    channelAnswerMs: null,
    channelOpenMs: null,
  } as const
  const on = (transport: 'media' | 'webrtc', fallback: 'command' | null, pageMs: number): LiveOpenReport => ({
    ...base,
    step: 'transport',
    transport,
    fallback,
    pageMs,
  })
  const begun = (): LiveOpening =>
    pageReported(pageReported(pageStarted(tapped()), ready(100), TAP + 300), on('media', null, 101), TAP + 301)

  it('is timed from the same press to the same drawn picture, and says how it came', () => {
    const o = pageReported(
      pageReported(begun(), connected(120), TAP + 320),
      { ...base, step: 'drawn', pageMs: 300, signal: 'frame', served: 'low', how: HOW },
      TAP + 500,
    )
    expect(liveOpenLine(o, 'closed', CONTEXT, TAP + 600)).toMatchObject({
      transport: 'media',
      fallback: null,
      connectedMs: 320,
      drawnMs: 500,
      profileRequested: 'automatic-fixed',
      profileServed: 'low',
      ...HOW,
    })
  })

  it('a chosen quality keeps its name', () => {
    expect(liveOpenLine(begun(), 'closed', { ...CONTEXT, requested: 'high' }, TAP + 600).profileRequested).toBe('high')
  })

  it('counts the attempts that failed before the picture, on the connection it stayed on', () => {
    let o = pageReported(begun(), { ...base, step: 'trouble', pageMs: 900, failure: 'ticket-late' }, TAP + 1_100)
    o = pageReported(o, { ...base, step: 'trouble', pageMs: 1_900, failure: 'no-picture' }, TAP + 2_100)
    expect(liveOpenLine(o, 'closed', CONTEXT, TAP + 3_000)).toMatchObject({
      transport: 'media',
      fallback: null,
      failures: 2,
      lastFailure: 'no-picture',
    })
    // Another document starts from nothing.
    expect(liveOpenLine(pageStarted(o), 'closed', CONTEXT, TAP + 3_000)).toMatchObject({ failures: 0, lastFailure: null })
  })

  it('that went to WebRTC says why, counts the time from the press, and lends it no connection', () => {
    let o = pageReported(begun(), connected(120), TAP + 320)
    o = pageReported(o, on('webrtc', 'command', 5_000), TAP + 5_200)
    expect(o.connectedMs).toBeNull()
    o = pageReported(o, { ...base, step: 'drawn', pageMs: 5_900, signal: 'frame', served: 'low' }, TAP + 6_100)
    expect(liveOpenLine(o, 'closed', CONTEXT, TAP + 6_200)).toMatchObject({
      transport: 'webrtc',
      fallback: 'command',
      connectedMs: null,
      drawnMs: 6_100,
      profileRequested: 'auto',
      codec: null,
    })
  })
})
