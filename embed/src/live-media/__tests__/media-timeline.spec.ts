/** planning#1368 — the host's timeline commands on the media connection's player, and its news in the host's words. */
import type { TimelineNews } from '@dominevo/ui-library/media-player'
import { beforeEach, describe, expect, it } from 'vitest'
import { createMediaTimeline, type MediaTimeline } from '../media-timeline'

const AT = 1_700_000_000_000
let asked: unknown[][]
let heard: unknown[][]
let timeline: MediaTimeline

const told = (what: string): unknown[] => heard.filter(([kind]) => kind === what).map(([, value]) => value)
const says = (...news: TimelineNews[]): void => news.forEach((one) => timeline.news(one))
const state = (word: 'live' | 'loading' | 'playing' | 'paused' | 'ended'): TimelineNews => ({ kind: 'state', state: word })
const refused = (command: string, reason: string): TimelineNews => ({ kind: 'refused', command, reason })
const gap: TimelineNews = { kind: 'gap', atMs: AT, nextAtMs: null }

function open(startMs: number | null = null, hasPlayer = true): void {
  asked = []
  heard = []
  const hears =
    (kind: string) =>
    (...values: unknown[]): void =>
      void heard.push([kind, ...values])
  timeline = createMediaTimeline({
    startMs,
    hears: {
      state: hears('state'),
      shows: hears('shows'),
      position: hears('position'),
      scrubDrawn: hears('scrubDrawn'),
      stepRefused: hears('stepRefused'),
      note: hears('note'),
      notDone: hears('notDone'),
    },
    gestures: {
      wire: hears('wire'),
      state: hears('gestureState'),
      position: hears('gesturePosition'),
      failed: hears('gestureFailed'),
    },
  })
  const asks =
    (what: string) =>
    (...values: unknown[]): void =>
      void asked.push([what, ...values.filter((value) => value !== undefined)])
  if (!hasPlayer) return
  timeline.hold({
    timeline: {
      seek: asks('seek'),
      scrubStart: asks('scrubStart'),
      scrubTo: asks('scrubTo'),
      scrubCommit: asks('scrubCommit'),
      setRate: asks('setRate'),
      pause: asks('pause'),
      resume: asks('resume'),
      step: asks('step'),
      goLive: asks('goLive'),
      warm: asks('warm'),
    },
  })
}

beforeEach(() => open())

describe('what the host asks', () => {
  it('starts where the page was opened', () => {
    expect(timeline.start()).toEqual({ kind: 'live' })
    expect(timeline.place()).toBeNull()
    open(AT)
    expect(timeline.start()).toEqual({ kind: 'recorded', atMs: AT })
    expect(timeline.place()).toEqual({ atMs: AT, rate: 1 })
  })

  it('has the next player begin where the last one stood', () => {
    timeline.seek(AT)
    says({ kind: 'position', atMs: AT + 500 })
    timeline.setRate(2)
    timeline.setRate(0)
    timeline.hold(null)
    asked = []
    expect(timeline.start()).toEqual({ kind: 'recorded', atMs: AT + 500 })
    timeline.hold({ timeline: noPlayer })
    expect(asked).toEqual([['setRate'], ['pause']])
  })

  it('takes speed 0 for a pause, and any other after it for the way on', () => {
    timeline.seek(AT)
    timeline.setRate(0)
    timeline.setRate(2)
    timeline.setRate(4)
    expect(asked).toEqual([['seek', AT], ['setRate', 1], ['pause'], ['setRate', 2], ['resume'], ['setRate', 4]])
  })

  it.each([
    ['a pause', () => timeline.setRate(0)],
    ['a step', () => timeline.step(1, 's1')],
  ])('keeps %s over a new position', (_name, stand) => {
    timeline.seek(AT)
    stand()
    asked = []
    timeline.seek(AT + 10_000)
    expect(asked).toEqual([['seek', AT + 10_000], ['setRate', 1], ['pause']])
    expect(timeline.place()).toEqual({ atMs: AT + 10_000, rate: 0 })
  })

  it('keeps a speed chosen while live for the recording, and forgets it with it', () => {
    timeline.setRate(2)
    expect(asked).toEqual([])
    timeline.seek(AT)
    timeline.goLive()
    timeline.seek(AT)
    expect(asked).toEqual([['seek', AT], ['setRate', 2], ['goLive'], ['seek', AT], ['setRate', 1]])
  })

  it('drags', () => {
    timeline.scrubTo(AT)
    timeline.scrubStart('d1')
    timeline.scrubStart('d1')
    timeline.scrubTo(AT + 1, { mode: 'fine', velocity: 3 })
    timeline.scrubCommit(AT + 2, 'd1')
    expect(asked).toEqual([
      ['scrubStart', 'd1'],
      ['scrubTo', AT + 1, { mode: 'fine', velocity: 3 }],
      ['scrubCommit', AT + 2, 'd1'],
      ['setRate', 1],
    ])
  })

  it('tells the host when there is no player to ask', () => {
    open(null, false)
    timeline.seek(AT)
    expect(told('state')).toEqual(['error'])
    expect(told('notDone')).toEqual(['seek'])
    expect(told('gestureFailed')).toHaveLength(1)
  })
})

describe('what the host hears', () => {
  it('a recording that plays, stands and ends', () => {
    timeline.seek(AT)
    says(state('loading'), { kind: 'position', atMs: AT + 40 }, state('playing'), state('paused'), state('ended'))
    expect(told('state')).toEqual(['loading', 'playing', 'paused', 'ended'])
    expect(told('shows')).toEqual(told('state'))
    expect(told('position')).toEqual([AT + 40])
    expect(timeline.place()).toEqual({ atMs: AT + 40, rate: 1 })
  })

  it('a gap, and not the pause it ends in, which nobody asked for', () => {
    timeline.seek(AT)
    says(state('loading'), gap, state('paused'))
    expect(told('state')).toEqual(['loading', 'gap'])
    timeline.seek(AT + 60_000)
    says(state('loading'), state('playing'), state('paused'))
    expect(told('state')).toEqual(['loading', 'gap', 'loading', 'playing', 'paused'])
  })

  it('no pause in a drag', () => {
    timeline.scrubStart('d1')
    says(state('paused'), { kind: 'scrub-drawn', dragId: 'd1' })
    timeline.scrubCommit(AT)
    says(state('loading'), state('playing'))
    expect(told('state')).toEqual(['loading', 'playing'])
    expect(told('scrubDrawn')).toHaveLength(1)
  })

  it.each([
    ['command-unsupported', 'recorded-not-offered'],
    ['not-found', 'recorded-not-allowed'],
    ['no-source', 'recorded-failed'],
  ])('a refusal while the live picture stays: %s', (reason, note) => {
    timeline.seek(AT)
    says(state('loading'), refused('seek', reason), state('live'))
    expect(told('state')).toEqual(['loading', 'error'])
    expect(told('note')).toEqual([note])
    expect(told('shows').at(-1)).toBe('live')
    expect(told('notDone')).toEqual(['seek'])
    expect(timeline.place()).toBeNull()
  })

  it('a refusal that comes before any other news, and asks no more of that player', () => {
    timeline.hold({
      timeline: { ...noPlayer, seek: () => says(refused('seek', 'command-unsupported')) },
    })
    timeline.seek(AT)
    expect(told('state')).toEqual(['error'])
    expect(told('shows').at(-1)).toBe('live')
    expect(asked).toEqual([])
  })

  it('a refusal in a recording, and not the pause it ends in', () => {
    timeline.seek(AT)
    says(state('playing'), refused('seek', 'busy'), state('paused'))
    expect(told('state')).toEqual(['playing', 'error'])
    expect(timeline.place()).not.toBeNull()
  })

  it('leaves the reason of a view that could not be opened to the place of its picture', () => {
    open(AT)
    says(refused('open', 'command-unsupported'))
    expect(told('state')).toEqual(['error'])
    expect(told('note')).toEqual([])
  })

  it('takes the note back with the next recorded picture, and on the way to live', () => {
    says({ kind: 'position', atMs: AT })
    timeline.goLive()
    expect(told('note')).toEqual([null, null])
  })

  it('only the log knows of a warm-up or a speed that was refused', () => {
    says(refused('warm', 'busy'), refused('setRate', 'command-unsupported'))
    expect(told('state')).toEqual([])
    expect(told('note')).toEqual([])
    expect(told('notDone')).toEqual(['warm', 'setRate'])
  })

  it('nothing of a live picture that was never left', () => {
    says(state('live'))
    expect(told('state')).toEqual([])
  })

  it('live at once where the live picture is there already', () => {
    timeline.goLive()
    expect(told('state')).toEqual(['live'])
    timeline.seek(AT)
    says(state('playing'))
    timeline.goLive()
    expect(told('state')).toEqual(['live', 'playing'])
    says(state('live'))
    expect(told('state')).toEqual(['live', 'playing', 'live'])
  })
})

describe('what measures a gesture', () => {
  it('is answered at once, and gets the first picture of the new position', () => {
    timeline.seek(AT)
    says(state('loading'), { kind: 'position', atMs: AT }, state('playing'), { kind: 'position', atMs: AT + 250 })
    expect(told('wire')).toEqual(['seek'])
    expect(told('gestureState')).toEqual(['loading', 'playing'])
    expect(heard.filter(([kind]) => kind === 'gesturePosition')).toEqual([['gesturePosition', null, false]])
  })

  it('counts each picture of a drag', () => {
    timeline.scrubStart('d1')
    timeline.scrubTo(AT)
    says({ kind: 'position', atMs: AT }, { kind: 'position', atMs: AT + 1 })
    expect(told('wire')).toEqual(['scrubStart', 'scrubTo'])
    expect(heard.filter(([kind]) => kind === 'gesturePosition')).toEqual([
      ['gesturePosition', null, true],
      ['gesturePosition', null, true],
    ])
  })
})

const nothing = (): void => undefined
const noPlayer = {
  seek: nothing,
  scrubStart: nothing,
  scrubTo: nothing,
  scrubCommit: nothing,
  setRate: () => void asked.push(['setRate']),
  pause: () => void asked.push(['pause']),
  resume: nothing,
  step: nothing,
  goLive: nothing,
  warm: nothing,
}
