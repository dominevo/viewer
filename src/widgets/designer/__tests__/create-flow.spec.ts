import { describe, expect, it } from 'vitest'
import {
  CREATE_STEPS,
  FAMILIES_OF_PLACE,
  WIDGET_PLACES,
  defaultVariant,
  formatsOf,
  isRoundFamily,
  isVariantOf,
  nextStep,
  previousStep,
  stepPill,
} from '../create-flow.js'

describe('the steps', () => {
  it('counts n / 4 and walks forward and back', () => {
    expect(CREATE_STEPS).toEqual(['where', 'what', 'value', 'final'])
    expect(stepPill('where')).toEqual({ index: 1, total: 4 })
    expect(stepPill('final')).toEqual({ index: 4, total: 4 })
    expect(nextStep('where')).toBe('what')
    expect(nextStep('final')).toBe('final')
    expect(previousStep('what')).toBe('where')
    expect(previousStep('where')).toBeNull()
  })
})

describe('places, types and formats', () => {
  it('offers the slots of the watch round first, and lists every format of a place in the order designs keep', () => {
    expect(FAMILIES_OF_PLACE.watch).toEqual(['accessoryCircular', 'accessoryCorner', 'accessoryRectangular', 'accessoryInline'])
    expect(formatsOf('watch')).toEqual(['accessoryCircular', 'accessoryRectangular', 'accessoryInline', 'accessoryCorner'])
    for (const place of WIDGET_PLACES) expect([...formatsOf(place)].sort()).toEqual([...FAMILIES_OF_PLACE[place]].sort())
  })

  it('knows the round faces', () => {
    expect(isRoundFamily('accessoryCircular')).toBe(true)
    expect(isRoundFamily('small')).toBe(false)
  })
})

describe('the variants', () => {
  it('starts on the first variant and recognises its own', () => {
    expect(defaultVariant('gauge')).toBe('arc')
    expect(isVariantOf('gauge', 'zones')).toBe(true)
    expect(isVariantOf('gauge', 'number')).toBe(false)
  })
})
