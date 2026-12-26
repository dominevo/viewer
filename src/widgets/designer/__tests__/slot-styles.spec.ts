/**
 * Which types and styles a slot offers (planning#1653): read off what the slot would draw, so a style that draws nothing of
 * its own there (a bar on a round face, a chart on one line) is not offered.
 */
import { describe, expect, it } from 'vitest'

import { WIDGET_TYPES, type WidgetFamily } from '../create-flow.js'
import { hasRowRoom, stylesFor, typesFor, writesUnit } from '../slot-styles.js'

const CAMERA_LESS = WIDGET_TYPES.filter((type) => type !== 'camera')

describe('the styles of a slot', () => {
  it.each(['small', 'medium', 'accessoryRectangular'] as const)('%s has room for every style', (family) => {
    expect(stylesFor('value', [family])).toEqual(['number', 'trend'])
    expect(stylesFor('gauge', [family])).toEqual(['arc', 'bar', 'full', 'zones', 'stack'])
    expect(stylesFor('line', [family])).toEqual(['line', 'area', 'extremes', 'bars'])
    expect(stylesFor('list', [family])).toEqual(['rows', 'grid'])
  })

  it('a round face has no bar, one kind of line and no list', () => {
    expect(stylesFor('value', ['accessoryCircular'])).toEqual(['number', 'trend'])
    expect(stylesFor('gauge', ['accessoryCircular'])).toEqual(['arc', 'full', 'zones', 'stack'])
    expect(stylesFor('line', ['accessoryCircular'])).toEqual(['line'])
    expect(stylesFor('list', ['accessoryCircular'])).toEqual([])
  })

  it('a corner has its one curved gauge, plain or in zones', () => {
    expect(stylesFor('value', ['accessoryCorner'])).toEqual(['number'])
    expect(stylesFor('gauge', ['accessoryCorner'])).toEqual(['arc', 'zones'])
    expect(stylesFor('line', ['accessoryCorner'])).toEqual([])
  })

  it('a line of text has the value, a state and a list', () => {
    expect(typesFor(['accessoryInline'])).toEqual(['value', 'control', 'list'])
    expect(stylesFor('value', ['accessoryInline'])).toEqual(['number'])
    expect(stylesFor('list', ['accessoryInline'])).toEqual(['rows'])
  })

  it('a design saved with several formats keeps every style one of them draws', () => {
    expect(stylesFor('gauge', ['accessoryCircular', 'accessoryRectangular', 'accessoryInline'])).toContain('bar')
  })
})

describe('the types of a slot', () => {
  it.each<readonly [WidgetFamily, readonly string[]]>([
    ['small', WIDGET_TYPES],
    ['medium', WIDGET_TYPES],
    ['accessoryRectangular', CAMERA_LESS],
    ['accessoryCircular', ['value', 'gauge', 'line', 'control']],
    ['accessoryCorner', ['value', 'gauge', 'control']],
  ])('%s', (family, types) => {
    expect(typesFor([family])).toEqual(types)
  })
})

describe('what a slot has room for', () => {
  it('rows of text everywhere but on a round face and on one line', () => {
    expect((['small', 'medium', 'accessoryRectangular', 'accessoryCircular', 'accessoryCorner', 'accessoryInline'] as const).filter((family) => hasRowRoom([family]))).toEqual(['small', 'medium', 'accessoryRectangular'])
  })

  it('the unit on a round face only under a plain number, and a percent in a full ring', () => {
    const round = (type: 'value' | 'gauge', variant: 'number' | 'trend' | 'arc' | 'full', unit: string): boolean => writesUnit({ families: ['accessoryCircular'], type, variant }, unit)
    expect(round('value', 'number', '°C')).toBe(true)
    expect(round('value', 'trend', '°C')).toBe(false)
    expect(round('gauge', 'arc', '°C')).toBe(false)
    expect(round('gauge', 'full', '°C')).toBe(false)
    expect(round('gauge', 'full', '%')).toBe(true)
    expect(writesUnit({ families: ['accessoryCorner'], type: 'gauge', variant: 'arc' }, '°C')).toBe(true)
  })
})
