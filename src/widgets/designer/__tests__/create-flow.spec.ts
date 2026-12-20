import { describe, expect, it } from 'vitest'
import {
  CREATE_STEPS,
  FAMILIES_OF_PLACE,
  WIDGET_PLACES,
  defaultFormat,
  defaultVariant,
  formatsOf,
  isRoundFamily,
  isVariantOf,
  nextStep,
  previousStep,
  stepPill,
  typesFor,
  variantsFor,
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
  it('offers a camera only on the home screen', () => {
    expect(typesFor('home')).toContain('camera')
    expect(typesFor('lock')).not.toContain('camera')
  })

  it('gives each place its formats, the first being the default', () => {
    for (const place of WIDGET_PLACES) {
      expect(formatsOf(place)).toEqual(FAMILIES_OF_PLACE[place])
      expect(defaultFormat(place)).toBe(FAMILIES_OF_PLACE[place][0])
    }
    expect(formatsOf('home')).toEqual(['small', 'medium'])
  })

  it('knows the round faces', () => {
    expect(isRoundFamily('accessoryCircular')).toBe(true)
    expect(isRoundFamily('small')).toBe(false)
  })
})

describe('the variants', () => {
  it('offers every variant of a type, the first being the default', () => {
    expect(variantsFor('gauge')).toEqual(['arc', 'bar', 'full', 'zones'])
    expect(variantsFor('line')).toEqual(['line', 'area', 'extremes', 'bars'])
    expect(variantsFor('value')).toEqual(['number', 'trend'])
  })

  it('starts on the first variant and recognises its own', () => {
    expect(defaultVariant('gauge')).toBe('arc')
    expect(isVariantOf('gauge', 'zones')).toBe(true)
    expect(isVariantOf('gauge', 'number')).toBe(false)
  })
})
