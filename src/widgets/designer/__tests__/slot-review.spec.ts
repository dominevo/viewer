/**
 * What a saved widget keeps and what a change of slot leaves out (planning#1653, review): the change text of an old trend, the
 * title of a small list, the values a smaller slot has no room for.
 */
import { describe, expect, it } from 'vitest'

import { slotGauge, slotValue, titledList } from '../fixtures/designer-fixtures.js'
import { mostValues, writesUnit } from '../slot-styles.js'
import { designFromDraft, draftFromRaw, showsUnits, unitsPatch, withSlot, type WidgetDraft } from '../widget-draft.js'

/** A Home trend as it was written before planning#1653: the number alone, and the change with its unit. */
const OLD_TREND = {
  version: 2,
  id: 'w1',
  name: 'Garden',
  place: 'home',
  families: ['small'],
  sources: [{ key: 'main', kind: 'device', deviceId: 7, cap: 'weather-station', path: 'temperature', trendWindow: '3h' }],
  sizes: {
    small: {
      kind: 'column',
      children: [
        { kind: 'text', bind: 'design.name', size: 's', ink: 'muted' },
        { kind: 'spacer' },
        { kind: 'text', bind: 'main.number', size: 'xl', weight: 'semibold', shrink: true },
        { kind: 'row', children: [{ kind: 'icon', bind: 'main.trendIcon', size: 's' }, { kind: 'text', bind: 'main.trend', size: 'xs', inkBind: 'main.trendInk' }], space: 'xs', align: 'center', showIf: 'main.hasTrend' },
      ],
      space: 'xs',
      grow: true,
    },
  },
  tap: 'open-device',
}

const read = (): WidgetDraft => {
  const draft = draftFromRaw(OLD_TREND)
  if (draft === null) throw new Error('a readable design')
  return draft
}

describe('the change of a trend', () => {
  it('stays as it was in a widget saved before, renamed and saved', () => {
    expect(designFromDraft({ ...read(), name: 'Balcony' })).toEqual({ ...OLD_TREND, name: 'Balcony' })
  })

  it('counts as a unit shown, and goes with the switch', () => {
    expect(showsUnits(read())).toBe(true)
    expect(JSON.stringify(designFromDraft({ ...read(), ...unitsPatch(false) }))).not.toContain('"main.trend"')
  })

  it('is only the arrow in the tree of a new widget without units: the face writes the change after it', () => {
    const tree = JSON.stringify(designFromDraft(slotValue('home', 'small', 'trend')))
    expect(tree).toContain('main.trendIcon')
    expect(tree).not.toContain('"main.trend"')
  })
})

describe('a small list under a title', () => {
  it('takes two values as rows: with a third the title would not be drawn', () => {
    expect(mostValues({ families: ['small'], type: 'list', variant: 'rows', title: 'Garden' })).toBe(2)
    expect(mostValues({ families: ['small'], type: 'list', variant: 'grid', title: 'Garden' })).toBe(4)
  })
})

describe('a change of slot', () => {
  it('drops the title before a value', () => {
    expect(withSlot(titledList(3), 'watch', 'accessoryRectangular')).toMatchObject({ title: '', bindings: titledList(3).bindings })
    expect(withSlot(titledList(3), 'home', 'small')).toMatchObject({ title: '', bindings: titledList(3).bindings })
    expect(withSlot(titledList(2), 'watch', 'accessoryRectangular').title).toBe(titledList().title)
  })

  it('carries the first value where the type becomes a plain value', () => {
    const gauge = { ...slotGauge('watch', 'accessoryCircular'), unit: '°F', precision: 1, showUnit: true }
    expect(withSlot(gauge, 'watch', 'accessoryInline')).toMatchObject({ type: 'value', bindings: gauge.bindings, unit: '°F', precision: 1, showUnit: true })
    // A plain value never stores a row's caption: it is not carried, or the preview would write a name the face does not.
    const [{ label: _caption, ...first }] = [titledList().bindings[0] ?? { key: '', deviceId: 0 }]
    expect(withSlot(titledList(), 'watch', 'accessoryCorner')).toMatchObject({ type: 'value' })
    expect(withSlot(titledList(), 'watch', 'accessoryCorner').bindings).toEqual([first])
  })
})

describe('the unit of a corner', () => {
  it('has room beside a gauge for a sign only, and beside a plain value for a word too', () => {
    const corner = (type: 'gauge' | 'value', unit: string): boolean => writesUnit({ families: ['accessoryCorner'], type, variant: type === 'gauge' ? 'arc' : 'number' }, unit)
    expect(['°C', '%', 'hPa', 'km/h'].map((unit) => corner('gauge', unit))).toEqual([true, true, false, false])
    expect(corner('value', 'hPa')).toBe(true)
  })
})
