import { describe, expect, it } from 'vitest'
import { STATUS_KINDS, statusLook, toStatusKind } from '../status-pill-model.js'

describe('status vocabulary', () => {
  it('maps the server words and their aliases', () => {
    expect(toStatusKind('online')).toBe('online')
    expect(toStatusKind('Running')).toBe('online')
    expect(toStatusKind(' crashed ')).toBe('failed')
    expect(toStatusKind('warning')).toBe('degraded')
    expect(toStatusKind('stopped')).toBe('offline')
    expect(toStatusKind('restarting')).toBe('updating')
  })

  it('an unanswered or unrecognised status is unknown, never offline', () => {
    expect(toStatusKind(null)).toBe('unknown')
    expect(toStatusKind(undefined)).toBe('unknown')
    expect(toStatusKind('')).toBe('unknown')
    expect(toStatusKind('banana')).toBe('unknown')
  })

  it('unknown looks different from offline (dashed outline vs solid fill)', () => {
    expect(statusLook('unknown')).toMatchObject({ look: 'outline', dashed: true })
    expect(statusLook('offline')).toMatchObject({ look: 'fill', dashed: false })
  })

  it('every kind has its own glyph and label key', () => {
    const looks = STATUS_KINDS.map(statusLook)
    expect(new Set(looks.map((l) => l.glyph)).size).toBe(STATUS_KINDS.length)
    expect(new Set(looks.map((l) => l.labelKey)).size).toBe(STATUS_KINDS.length)
  })
})
