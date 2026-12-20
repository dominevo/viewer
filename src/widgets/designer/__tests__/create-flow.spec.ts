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
import { HUB_SCHEMA_ACCEPTS_NEW_VARIANTS } from '../schema-gate.js'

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

describe('variants behind the schema gate', () => {
  it('is closed until the published schema carries the new vocabulary', () => {
    expect(HUB_SCHEMA_ACCEPTS_NEW_VARIANTS).toBe(false)
  })

  it('offers only the vocabulary the schema knows while the gate is closed', () => {
    expect(variantsFor('gauge')).toEqual(['arc', 'bar'])
    expect(variantsFor('value')).toEqual(['number'])
    expect(variantsFor('line')).toEqual(['line'])
  })

  it('offers the new ones once the schema accepts them', () => {
    expect(variantsFor('gauge', true)).toEqual(['arc', 'bar', 'full', 'zones'])
    expect(variantsFor('line', true)).toEqual(['line', 'area', 'extremes', 'bars'])
    expect(variantsFor('value', true)).toContain('trend')
  })

  it('starts on the first variant and recognises its own', () => {
    expect(defaultVariant('gauge')).toBe('arc')
    expect(isVariantOf('gauge', 'zones')).toBe(true)
    expect(isVariantOf('gauge', 'number')).toBe(false)
  })
})
