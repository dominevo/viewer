import { describe, expect, it } from 'vitest'
import { QUEUED, advanceJob, isJobFinished, jobPercent, type JobState } from '../job-progress-model.js'

const run = (...events: Parameters<typeof advanceJob>[1][]): JobState => events.reduce(advanceJob, QUEUED)
const failure = { name: 'EACCES', message: 'permission denied' }

describe('job transitions', () => {
  it('queued → running → succeeded', () => {
    expect(run({ type: 'start' }).kind).toBe('running')
    expect(run({ type: 'start' }, { type: 'succeed' }).kind).toBe('succeeded')
  })

  it('a running job with no known size is indeterminate, not 0 %', () => {
    const s = run({ type: 'start' })
    expect(s).toEqual({ kind: 'running', progress: { kind: 'unknown' } })
    expect(jobPercent(s)).toBeNull()
    expect(jobPercent(run({ type: 'start' }, { type: 'progress', fraction: null }))).toBeNull()
  })

  it('progress clamps and never goes backwards; an unknown report keeps what was known', () => {
    expect(jobPercent(run({ type: 'progress', fraction: 0.4 }))).toBe(40)
    expect(jobPercent(run({ type: 'progress', fraction: 0.4 }, { type: 'progress', fraction: 0.2 }))).toBe(40)
    expect(jobPercent(run({ type: 'progress', fraction: 0.4 }, { type: 'progress', fraction: null }))).toBe(40)
    expect(jobPercent(run({ type: 'progress', fraction: 7 }))).toBe(100)
  })

  it('a failure carries the error by name, and a late progress report does not revive it', () => {
    const s = run({ type: 'start' }, { type: 'fail', error: failure }, { type: 'progress', fraction: 0.9 })
    expect(s).toEqual({ kind: 'failed', error: failure })
    expect(isJobFinished(s)).toBe(true)
  })

  it('retry is the only way out of failed; a finished success stays', () => {
    expect(run({ type: 'fail', error: failure }, { type: 'retry' })).toEqual(QUEUED)
    expect(run({ type: 'succeed' }, { type: 'fail', error: failure }).kind).toBe('succeeded')
    expect(run({ type: 'succeed' }, { type: 'retry' }).kind).toBe('succeeded')
    expect(run({ type: 'fail', error: failure }, { type: 'succeed' }).kind).toBe('failed')
  })
})
