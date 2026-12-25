/** How the hub's ledger of a device reads: what changed, who did it, under which day, and what is said when it does not read. */
import { describe, expect, it } from 'vitest'

import type { Translate } from '../../../data/export-format.js'
import { rawOperation, samplePast, sampleRuns } from '../../fixtures/past-operations.js'
import { commandName, fieldName, valueName } from '../cap-words.js'
import { actorText, mergeOperations, operationDays, operationView, peopleOf, type OperationWording } from '../operation-model.js'
import { parseOperations, type Operation } from '../operation-parse.js'
import { parseRuns, runFacts } from '../run-model.js'

const NOW = new Date(2027, 2, 10, 18, 0).getTime()
const t: Translate = (key, opts) => {
  const word = key.split('.').slice(-1)[0] ?? key
  return opts === undefined ? word : `${word}(${Object.values(opts).join(',')})`
}
const nobody = { action: () => undefined, automation: () => undefined, addon: () => undefined }
const wording = (more: Partial<OperationWording> = {}): OperationWording => ({ t, language: 'en', now: NOW, names: nobody, technical: false, ...more })

function ops(raw: unknown): readonly Operation[] {
  const page = parseOperations(raw)
  if (page === null) throw new Error('unreadable')
  return page.operations
}
function one(more: Readonly<Record<string, unknown>>): Operation {
  const [op] = ops({ transitions: [rawOperation('x', NOW, more)], nextCursor: null })
  if (op === undefined) throw new Error('dropped')
  return op
}

describe('reading the ledger', () => {
  it('an answer of another shape is unreadable, not an empty past', () => {
    expect(parseOperations(null)).toBeNull()
    expect(parseOperations({ rows: [] })).toBeNull()
    expect(parseRuns(null)).toBeNull()
    expect(parseOperations({ transitions: [], nextCursor: null })).toEqual({ operations: [], nextCursor: null })
  })

  it('drops a row it cannot read and keeps the others and the cursor', () => {
    const page = parseOperations({ transitions: [{ id: 'half' }, rawOperation('ok', NOW, {})], nextCursor: 'c' })
    expect(page?.operations.map((o) => o.id)).toEqual(['ok'])
    expect(page?.nextCursor).toBe('c')
  })
})

describe('what happened', () => {
  it('on and off need no name, any other value has its own and its unit', () => {
    expect(operationView(one({ from: false, to: true }), wording()).what).toBe('off → on')
    const temp = operationView(one({ capName: 'climate-control', field: 'target', from: 20, to: 21.5 }), wording()).what
    expect(temp).toContain(fieldName('climate-control', 'target', 'en'))
    expect(temp).toMatch(/20.* → 21\.5/)
  })

  it('a value that was not recorded is a dash, never "off"', () => {
    expect(operationView(one({ from: null, to: true }), wording()).what).toBe('— → on')
    expect(valueName('switch', 'on', null, 'en', { on: 'on', off: 'off' })).toBe('—')
  })

  it('a command that names no field is told by its button, and an unknown one by its method', () => {
    expect(operationView(one({ field: '*', command: { method: 'launchRocket', args: {}, error: null } }), wording()).what).toBe('launchRocket')
    expect(commandName('no-such-cap', 'go', {}, 'en')).toBeNull()
  })

  it('the hub\'s reason is under a refused command; its identifiers are for an administrator', () => {
    const refused = one({ outcome: 'failed', command: { method: 'setState', args: { on: true }, error: 'no answer' } })
    const labels = (technical: boolean): readonly string[] => operationView(refused, wording({ technical })).details.map((d) => d.label)
    expect(operationView(refused, wording())).toMatchObject({ failed: true, details: expect.arrayContaining([{ label: 'reason', value: 'no answer' }]) })
    expect(labels(false)).toEqual(['command', 'outcome', 'reason', 'when'])
    expect(labels(true)).toEqual(['command', 'outcome', 'reason', 'when', 'value', 'call', 'reference'])
  })
})

describe('who did it', () => {
  const who = (actor: unknown, more: Partial<OperationWording> = {}): string => actorText(one({ actor }).actor, wording(more))

  it('a person by name, an unknown author as unknown and not as the device', () => {
    expect(who({ kind: 'user', userId: 'u', username: 'Anna' })).toBe('Anna')
    expect(who({ kind: 'martian' })).toBe('unknown')
    expect(who({ kind: 'device', principal: null })).toBe('device')
  })

  it('an automation and an addon by name when known, by the general word otherwise', () => {
    const names = { action: () => 'Evening off', automation: () => 'Night block', addon: () => 'Sample bridge' }
    expect(who({ kind: 'action', actionId: 'a' }, { names })).toBe('Evening off')
    expect(who({ kind: 'action', actionId: 'a' })).toBe('automation')
    expect(who({ kind: 'addon', addonId: 'core-block-7' }, { names })).toBe('Night block')
    expect(who({ kind: 'addon', addonId: 'bridge', onBehalf: { principalName: 'Anna' } }, { names })).toBe('Sample bridge · Anna')
  })

  it('whoever the lock names, and how', () => {
    expect(who({ kind: 'device', principal: { name: 'Anna', method: 'pin' } })).toBe('Anna · pin')
    expect(who({ kind: 'device', principal: { userRef: '3', method: 'finger-vein' } })).toBe('slot(3) · fingerVein')
    expect(who({ kind: 'device', principal: { method: 'telepathy' } })).toBe('unknown')
  })
})

describe('the list', () => {
  it('is under its days, for everyone or for one person', () => {
    const past = ops(samplePast(NOW))
    expect(operationDays(past, null, wording()).map((d) => [d.label, d.rows.length])).toEqual([['today', 2], ['yesterday', 3]])
    const people = peopleOf(past, t)
    expect(people.map((p) => p.label)).toEqual(['Anna', 'Luca'])
    const anna = operationDays(past, people[0]?.key ?? '', wording()).flatMap((d) => d.rows.map((r) => r.id))
    expect(anna).toEqual(['op-1', 'op-5'])
  })

  it('keeps a row of two overlapping pages once, the newest first', () => {
    const past = ops(samplePast(NOW))
    expect(mergeOperations([past.slice(2), past.slice(0, 3)]).map((o) => o.id)).toEqual(['op-1', 'op-2', 'op-3', 'op-4', 'op-5'])
  })
})

describe('the runs of an appliance', () => {
  it('says what was measured, that one is still running, and never a zero for what was not', () => {
    const facts = parseRuns(sampleRuns(NOW))?.runs.map((r) => runFacts(r, 'en', t))
    expect(facts).toEqual(['running', 'Deep · hours(1,12) · 0.83 kWh · completed'])
  })
})
