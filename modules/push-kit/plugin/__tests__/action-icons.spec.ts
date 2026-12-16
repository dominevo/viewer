import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { NcNotificationActionIconSchema } from '../../../../src/data/notification-center'

// The enum is read from the viewer's mirror of the hub's button icon schema (the published types package does not
// export that schema by name); the Swift table must carry one symbol for every value.
const swift = readFileSync(join(__dirname, '../../ios/Core/ActionIcons.swift'), 'utf8')
const table = swift.slice(swift.indexOf('ruleSymbols'), swift.indexOf('typedSymbol'))
const mapped = [...table.matchAll(/"([a-z-]+)":\s*"([a-z.]+)"/g)].map((m) => ({ key: m[1], symbol: m[2] }))

describe('iOS action icon table', () => {
  it.each(NcNotificationActionIconSchema.options)('maps the %s icon to an SF Symbol', (icon) => {
    expect(mapped.find((m) => m.key === icon)?.symbol).toBeTruthy()
  })
  it('maps nothing the enum does not name', () => {
    const known: readonly string[] = NcNotificationActionIconSchema.options
    expect(mapped.filter((m) => !known.includes(m.key))).toEqual([])
  })
})
