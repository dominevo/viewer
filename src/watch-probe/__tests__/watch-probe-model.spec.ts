import { describe, expect, it } from 'vitest'
import { buildProbeConfig, formatProbeResult, hubBaseOf, parseProbeResult, scrubProbeText } from '../watch-probe-model.js'

const grant = { url: '/addon/example/jpeg/12.jpg?slot=low&w=320&fps=2&exp=1&sig=abc', expiresAt: 1_900_000_000_000 }

describe('buildProbeConfig', () => {
  it('keeps only the hub origin, the signed path and its expiry', () => {
    expect(buildProbeConfig('https://hub.example.test:8443/viewer/x', grant)).toEqual({
      hub: 'https://hub.example.test:8443',
      path: grant.url,
      exp: grant.expiresAt,
    })
  })

  it('refuses a grant that is not a root-relative path (it could point somewhere else)', () => {
    expect(buildProbeConfig('https://hub.example.test', { ...grant, url: 'https://other.example.test/x' })).toBeNull()
    expect(buildProbeConfig('https://hub.example.test', { ...grant, url: '//other.example.test/x' })).toBeNull()
  })

  it('refuses a hub address that is not a web address', () => {
    expect(hubBaseOf('not a url')).toBeNull()
    expect(hubBaseOf('file:///x')).toBeNull()
    expect(buildProbeConfig(null, grant)).toBeNull()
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
