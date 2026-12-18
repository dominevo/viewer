import { describe, expect, it } from 'vitest'
import { applyWatchState, watchStatusRows, buildProbeConfig, formatProbeResult, hubBaseOf, parseProbeResult, scrubProbeText } from '../watch-probe-model.js'

describe('buildProbeConfig', () => {
  it('keeps only the hub origin and the camera id', () => {
    expect(buildProbeConfig('https://hub.example.test:8443/viewer/x', 12)).toEqual({
      hub: 'https://hub.example.test:8443',
      camera: 12,
    })
  })

  it('refuses a camera id that is not a device id', () => {
    expect(buildProbeConfig('https://hub.example.test', 0)).toBeNull()
    expect(buildProbeConfig('https://hub.example.test', 1.5)).toBeNull()
  })

  it('refuses a hub address that is not a web address', () => {
    expect(hubBaseOf('not a url')).toBeNull()
    expect(hubBaseOf('file:///x')).toBeNull()
    expect(buildProbeConfig(null, 3)).toBeNull()
  })
})

describe('the result the watch sent', () => {
  it('drops a URL or a signed path an error text quoted', () => {
    expect(scrubProbeText('failed https://hub.example.test/x?sig=1 now')).toBe('failed <url> now')
    expect(scrubProbeText('GET /addon/a/jpeg/1.jpg?sig=zz failed')).toBe('GET <url> failed')
  })

  it('is one line with the verdict, the numbers and the scrubbed error', () => {
    const line = formatProbeResult({
      id: 'long-poll',
      title: 'x',
      status: 'fail',
      metrics: [{ name: 'frames', value: '0' }],
      error: 'NSURLErrorDomain -1001 https://hub.example.test/p',
    })
    expect(line).toBe('long-poll fail frames=0 error=NSURLErrorDomain -1001 <url>')
  })

  it('reads a malformed body as nothing, never a half result', () => {
    expect(parseProbeResult({ id: 'a', title: 'b', status: 'weird' })).toBeNull()
    expect(parseProbeResult(null)).toBeNull()
    expect(parseProbeResult({ id: 'a', title: 'b', status: 'pass', metrics: [{ name: 'n', value: 3 }, { name: 'k', value: 'v' }] })).toEqual({
      id: 'a',
      title: 'b',
      status: 'pass',
      metrics: [{ name: 'k', value: 'v' }],
    })
  })
})

describe('applyWatchState', () => {
  const first = { supported: true, paired: true, installed: false, reachable: false, activated: false }

  it('lets a watch-state event correct what activation answered before the session was ready', () => {
    const next = applyWatchState(first, { kind: 'watch-state', paired: true, installed: true, reachable: true, activated: true })
    expect(next).toEqual({ supported: true, paired: true, installed: true, reachable: true, activated: true })
  })

  it('keeps the previous state for an event that is not a watch-state', () => {
    expect(applyWatchState(first, { kind: 'watch-pair-state', paired: true })).toBe(first)
  })

  it('does not invent a state before activation answered', () => {
    expect(applyWatchState(null, { kind: 'watch-state', paired: true, installed: true })).toBeNull()
  })

  it('takes the last contact the bridge reports and keeps the previous one when an event has none', () => {
    const withContact = applyWatchState(first, { kind: 'watch-state', paired: true, installed: true, reachable: false, activated: true, lastContactAt: 1000 })
    expect(withContact?.lastContactAt).toBe(1000)
    expect(applyWatchState(withContact, { kind: 'watch-state', paired: true, installed: true, reachable: true, activated: true })?.lastContactAt).toBe(1000)
  })
})

describe('watchStatusRows', () => {
  const base = { supported: true, paired: true, installed: true, reachable: false, activated: true }

  it('says what each flag measures: installed but not open now is not "not reachable"', () => {
    expect(watchStatusRows(base)).toEqual([
      { id: 'paired', on: true },
      { id: 'installed', on: true },
      { id: 'open', on: false },
    ])
    expect(watchStatusRows({ ...base, reachable: true }).find((row) => row.id === 'open')?.on).toBe(true)
  })

  it('has no rows before the first answer or without a watch', () => {
    expect(watchStatusRows(null)).toEqual([])
    expect(watchStatusRows({ ...base, supported: false })).toEqual([])
  })
})
