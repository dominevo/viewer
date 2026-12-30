/** One talker at a time over the media connection (planning#1368), what a person sees of it, and its one log line. */
import type { TalkNews, TalkObstacle, TalkRefusal, TalkEnd } from '@dominevo/ui-library/media-player'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MediaTalks, TROUBLE_SHOWN_MS } from '../media-talks'

const report = { camera: 7, startedAfterMs: 120, sent: 40, dropped: 1, detail: 'the hub said so' }
const ended = (reason: TalkEnd): TalkNews => ({ state: 'ended', reason, report, obstacle: null })
const refused = (reason: TalkRefusal, obstacle: TalkObstacle | null = null): TalkNews => ({
  state: 'refused',
  reason,
  retryAfterS: 9,
  report,
  obstacle,
})

let said: unknown[] = []
let talks = new MediaTalks(() => undefined)
const log = vi.fn<(msg: string, deviceId: number, data: Readonly<Record<string, unknown>>) => void>()

/** A view as the player gives it: it answers a press at once, and says `ended` when it is let go. */
function view(deviceId: number, onStart: TalkNews | null = { state: 'starting', obstacle: null }): void {
  let isOn = false
  talks.hold(deviceId, {
    start: () => {
      said.push(['start', deviceId])
      if (onStart === null) return
      isOn = onStart.state === 'starting'
      talks.news(deviceId, onStart)
    },
    stop: () => {
      said.push(['stop', deviceId])
      if (!isOn) return
      isOn = false
      talks.news(deviceId, ended('released'))
      talks.news(deviceId, { state: 'idle', obstacle: null })
    },
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  said = []
  log.mockReset()
  talks = new MediaTalks(log)
})
afterEach(() => vi.useRealTimers())

it('starts in the touch itself, and goes through the states of the button', () => {
  view(7)
  talks.press(7)
  expect(said).toEqual([['start', 7]])
  expect(talks.state()).toEqual({ activeId: 7, micState: 'starting', trouble: null })
  talks.news(7, { state: 'talking', obstacle: null })
  expect(talks.state()).toEqual({ activeId: 7, micState: 'talking', trouble: null })
  talks.release()
  expect(talks.state()).toEqual({ activeId: null, micState: 'idle', trouble: null })
})

it('has one talker at a time: the other camera is let go first', () => {
  view(7)
  view(8)
  talks.press(7)
  talks.news(7, { state: 'talking', obstacle: null })
  talks.press(8)
  expect(said).toEqual([['start', 7], ['stop', 7], ['start', 8]])
  expect(talks.state()).toEqual({ activeId: 8, micState: 'starting', trouble: null })
  // Late news of the first one is not the second one's.
  talks.news(7, ended('failed'))
  expect(talks.state().activeId).toBe(8)
})

it.each([
  [refused('not-possible', 'no-microphone-access'), 'talk-no-microphone'],
  [refused('not-possible', 'hub'), 'talk-not-offered'],
  [refused('not-possible', 'camera'), 'talk-camera'],
  [refused('not-possible', 'not-open'), 'talk-live'],
  [refused('not-possible', 'recording'), 'talk-live'],
  [refused('busy'), 'talk-busy'],
  [refused('no-right'), 'talk-camera'],
  [refused('camera'), 'talk-camera'],
  [refused('camera-asleep'), 'talk-asleep'],
  [refused('failed'), 'talk-failed'],
  [refused('no-answer'), 'talk-failed'],
  [refused('microphone-denied'), 'talk-microphone'],
  [refused('no-microphone'), 'talk-microphone'],
])('says why a press led to no talk, for a while: %#', (news, word) => {
  view(7, news)
  talks.press(7)
  expect(talks.state()).toEqual({ activeId: null, micState: 'error', trouble: { deviceId: 7, word } })
  vi.advanceTimersByTime(TROUBLE_SHOWN_MS)
  expect(talks.state()).toEqual({ activeId: null, micState: 'idle', trouble: null })
})

it.each<[TalkEnd, string | null]>([
  ['released', null],
  ['view-closed', null],
  ['page-hidden', null],
  ['recording', null],
  ['silence', 'talk-ended'],
  ['time-limit', 'talk-ended'],
  ['session-lost', 'talk-ended'],
  ['connection-lost', 'talk-ended'],
  ['stream-changed', 'talk-ended'],
  ['no-right', 'talk-camera'],
  ['microphone-lost', 'talk-microphone'],
  ['failed', 'talk-failed'],
])('a talk that is over because of "%s" says %s', (reason, word) => {
  view(7)
  talks.press(7)
  talks.news(7, ended(reason))
  talks.news(7, { state: 'idle', obstacle: null })
  expect(talks.state().trouble?.word ?? null).toBe(word)
  expect(talks.state().activeId).toBeNull()
})

it('a new press takes the last trouble away', () => {
  view(7, refused('busy'))
  view(8)
  talks.press(7)
  talks.press(8)
  expect(talks.state()).toEqual({ activeId: 8, micState: 'starting', trouble: null })
  vi.advanceTimersByTime(TROUBLE_SHOWN_MS)
  expect(talks.state().activeId).toBe(8)
})

it('says that it needs the live picture when there is no view, or the view is closing and says nothing', () => {
  talks.press(7)
  expect(talks.state().trouble).toEqual({ deviceId: 7, word: 'talk-live' })
  view(8, null)
  talks.press(8)
  expect(talks.state().trouble).toEqual({ deviceId: 8, word: 'talk-live' })
})

it('is over when its view goes', () => {
  view(7)
  talks.press(7)
  talks.hold(7, null)
  expect(talks.state()).toEqual({ activeId: null, micState: 'idle', trouble: null })
  talks.news(7, ended('view-closed'))
  expect(talks.state().trouble).toBeNull()
  expect(log).toHaveBeenCalledTimes(1)
})

it('writes one line for each ending, with the words that are not for a person', () => {
  view(7)
  talks.press(7)
  talks.news(7, { state: 'talking', obstacle: null })
  expect(log).not.toHaveBeenCalled()
  talks.news(7, ended('silence'))
  view(8, refused('not-possible', 'hub'))
  talks.press(8)
  expect(log.mock.calls).toEqual([
    ['talk ended', 7, { reason: 'silence', startedAfterMs: 120, sent: 40, dropped: 1, detail: 'the hub said so' }],
    [
      'talk refused',
      8,
      {
        reason: 'not-possible',
        obstacle: 'hub',
        retryAfterS: 9,
        startedAfterMs: 120,
        sent: 40,
        dropped: 1,
        detail: 'the hub said so',
      },
    ],
  ])
})

it('tells its listeners, and the same state is the same object', () => {
  const heard = vi.fn()
  const off = talks.subscribe(heard)
  expect(talks.state()).toBe(talks.state())
  view(7)
  talks.press(7)
  expect(heard).toHaveBeenCalled()
  off()
  heard.mockReset()
  talks.release()
  expect(heard).not.toHaveBeenCalled()
})
