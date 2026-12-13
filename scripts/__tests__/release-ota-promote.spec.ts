import { describe, expect, it } from 'vitest'
// @ts-expect-error: a plain .js script, no declaration file
import { dispatchArgs, parsePromoteArgs } from '../release-ota-promote.js'

describe('release-ota-promote', () => {
  it('accepts no arguments', () => {
    expect(parsePromoteArgs([])).toEqual({ ok: true })
  })
  it('refuses a tag, naming why', () => {
    for (const tag of ['ota-0.1.85', 'beta-0.1.84', '0.1.85', 'v0.1.85']) {
      const r = parsePromoteArgs([tag])
      expect(r.ok).toBe(false)
      expect(r.reason).toMatch(/no tag/)
    }
  })
  it('refuses any other argument', () => {
    const r = parsePromoteArgs(['--force'])
    expect(r).toEqual({ ok: false, reason: 'promote takes no arguments' })
  })
  it('dispatches viewer-pin with promote=true on the server repo', () => {
    expect(dispatchArgs()).toEqual(['workflow', 'run', 'viewer-pin.yml', '--repo', 'dominevo/server', '-f', 'promote=true'])
  })
})
