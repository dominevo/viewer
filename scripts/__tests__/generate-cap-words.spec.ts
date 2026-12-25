/**
 * The generator of the words of a device's past (planning#1422): the committed file is the hub's vocabulary.
 * Each branch runs against a drifted input, never by editing node_modules.
 */
import { CAP_VOCABULARY_BY_NAME } from '@dominevo/types'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs script
import { drift, expectedSource, wordsOf } from '../generate-cap-words.mjs'

describe('the cap words generator', () => {
  it('is in sync with the committed file and the hub vocabulary', () => {
    expect(drift(expectedSource(CAP_VOCABULARY_BY_NAME))).toBeNull()
  })

  it('a capability the hub adds or drops is drift', () => {
    const [first, ...others] = Object.entries(CAP_VOCABULARY_BY_NAME)
    expect(first).toBeDefined()
    expect(drift(expectedSource(Object.fromEntries(others)))).toBe('stale')
    const added = { state: [{ field: 'glow', label: { key: 'k', en: 'Glow' }, unit: 'lx' }] }
    expect(drift(expectedSource({ ...CAP_VOCABULARY_BY_NAME, 'brand-new': added }))).toBe('stale')
  })

  it('copies the label, the unit and the arguments that tell two commands apart, and leaves out a capability with no words', () => {
    expect(wordsOf({ state: [{ field: 'glow', label: { key: 'k', en: 'Glow' }, unit: 'lx' }], actions: [{ method: 'set', label: { key: 'm', en: 'Set' }, args: { on: true } }] })).toEqual({
      fields: { glow: { label: { key: 'k', en: 'Glow' }, unit: 'lx' } },
      commands: [{ method: 'set', label: { key: 'm', en: 'Set' }, args: { on: true } }],
    })
    expect(wordsOf({})).toBeNull()
  })
})
