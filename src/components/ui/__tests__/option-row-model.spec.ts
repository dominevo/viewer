import { describe, expect, it } from 'vitest'

import { OPTION_STATES, optionIndicator, optionWordKey } from '../option-row-model.js'

describe('option row model', () => {
  it('has the four states', () => {
    expect([...OPTION_STATES]).toEqual(['idle', 'chosen', 'right', 'wrong'])
  })

  it('names right and wrong with a word, never by colour alone', () => {
    expect(optionWordKey('right')).toBe('v2.kit.option.right')
    expect(optionWordKey('wrong')).toBe('v2.kit.option.wrong')
    expect(optionWordKey('chosen')).toBe('v2.kit.option.chosen')
    expect(optionWordKey('idle')).toBeNull()
  })

  it('gives each state its own shape', () => {
    const shapes = OPTION_STATES.map(optionIndicator)
    expect(new Set(shapes).size).toBe(4)
    expect(optionIndicator('right')).toBe('check')
    expect(optionIndicator('wrong')).toBe('cross')
  })
})
