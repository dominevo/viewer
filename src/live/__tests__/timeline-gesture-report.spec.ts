/** planning#1368 — the page's message is read against closed lists; what this build does not know is no report. */
import { describe, expect, it } from 'vitest'

import { coerceTimelineGestureReport, parseTimelineGestureReport } from '../timeline-gesture-report.js'

const base = { type: 'timelineGesture', gesture: 'g1', deviceId: 7, pageMs: 1_200.5 }

describe('timeline gesture reports', () => {
  it.each([
    [{ ...base, step: 'taken' }],
    [{ ...base, step: 'held' }],
    [{ ...base, step: 'picture', signal: 'frame' }],
    [{ ...base, step: 'moving', signal: 'position' }],
    [{ ...base, step: 'released', follow: { pictures: 3, longestWaitMs: 80, medianWaitMs: null } }],
    [{ ...base, step: 'ended', reason: 'gap' }],
  ])('%j passes in both forms', (message) => {
    expect(coerceTimelineGestureReport(message)).toEqual(message)
    expect(parseTimelineGestureReport(JSON.stringify(message))).toEqual(message)
  })

  it.each([
    [{ ...base, type: 'liveOpen', step: 'taken' }],
    [{ ...base, step: 'arrived' }],
    [{ ...base, step: 'picture', signal: 'http://hub.test/?token=x' }],
    [{ ...base, step: 'ended', reason: 'because' }],
    [{ ...base, step: 'released', follow: { pictures: -1 } }],
    [{ ...base, step: 'released' }],
    [{ ...base, step: 'taken', pageMs: Number.NaN }],
    [{ ...base, step: 'taken', gesture: 4 }],
    [null],
  ])('%j is no report', (message) => {
    expect(coerceTimelineGestureReport(message)).toBeNull()
  })

  it('anything else in the message is left behind', () => {
    expect(coerceTimelineGestureReport({ ...base, step: 'taken', url: 'http://hub.test' })).toEqual({ ...base, step: 'taken' })
    expect(parseTimelineGestureReport('{"timelineGesture"')).toBeNull()
  })

  it('a wait nobody measured stays empty', () => {
    expect(coerceTimelineGestureReport({ ...base, step: 'released', follow: { pictures: 0, longestWaitMs: 'x' } })).toMatchObject({
      follow: { pictures: 0, longestWaitMs: null, medianWaitMs: null },
    })
  })
})
