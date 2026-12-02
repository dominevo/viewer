/**
 * A snooze window narrowed to one addon-event payload value (planning#859): the
 * viewer must parse it WITHOUT stripping `payloadMatch`, judge it by the hub's
 * bounds, and say it as `key = value`.
 */
import { describe, expect, it } from 'vitest'
import { NcSnoozeInputSchema, NcSnoozeSchema } from '../../../data/notification-center.js'
import { snoozePayloadMatchPairs } from '../snooze-options.js'
import enLocale from '../../../../locales/en.json'
import itLocale from '../../../../locales/it.json'

const BASE = {
  id: 's1',
  userId: 'u',
  scope: 'rule',
  ruleId: 'r1',
  startedAt: 1,
  expiresAt: 2,
  global: false,
  summary: true,
}

describe('snooze payloadMatch', () => {
  it('survives reading a window — the field is not stripped', () => {
    const parsed = NcSnoozeSchema.parse({ ...BASE, payloadMatch: { series: 'Shark Tales' } })
    expect(parsed.payloadMatch).toEqual({ series: 'Shark Tales' })
  })

  it('survives the input schema too', () => {
    const parsed = NcSnoozeInputSchema.parse({
      scope: 'rule',
      ruleId: 'r1',
      durationMinutes: 60,
      payloadMatch: { series: 'X' },
    })
    expect(parsed.payloadMatch).toEqual({ series: 'X' })
  })

  it('refuses what the hub refuses: empty, over 8 keys, empty value', () => {
    expect(NcSnoozeSchema.safeParse({ ...BASE, payloadMatch: {} }).success).toBe(false)
    const nine = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`k${i}`, 'v']))
    expect(NcSnoozeSchema.safeParse({ ...BASE, payloadMatch: nine }).success).toBe(false)
    const eight = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`k${i}`, 'v']))
    expect(NcSnoozeSchema.safeParse({ ...BASE, payloadMatch: eight }).success).toBe(true)
    expect(NcSnoozeSchema.safeParse({ ...BASE, payloadMatch: { a: '' } }).success).toBe(false)
  })

  it('a window without it is unchanged', () => {
    expect(NcSnoozeSchema.parse(BASE).payloadMatch).toBeUndefined()
    expect(snoozePayloadMatchPairs(undefined)).toEqual([])
  })

  it('lists the filter as key = value pairs, in key order', () => {
    expect(snoozePayloadMatchPairs({ b: '2', a: '1' })).toEqual([
      { key: 'a', value: '1' },
      { key: 'b', value: '2' },
    ])
  })

  it('has the words in en and it', () => {
    expect(enLocale.v2.nc.snooze.payloadOnly).toContain('{{key}} = {{value}}')
    expect(itLocale.v2.nc.snooze.payloadOnly).toContain('{{key}} = {{value}}')
  })
})
