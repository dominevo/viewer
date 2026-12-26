/** What a slot leaves out and what the next one brings back (planning#1653). */
import { describe, expect, it } from 'vitest'

import { STATION, slotGauge, slotValue, stationGauge, titledList } from '../fixtures/designer-fixtures.js'
import { beforeSlot, leftOutOf, withRoom, type Slotted } from '../slot-memory.js'
import { newDraft, unitsPatch, withSlot, withVariant, type WidgetDraft } from '../widget-draft.js'
import type { WidgetFamily } from '../create-flow.js'

const [TEMPERATURE] = STATION.values
const HUMIDITY = { key: 'main', deviceId: STATION.id, cap: 'weather-station', path: 'humidity' } as const
const onWatch = (from: WidgetDraft, family: WidgetFamily): Slotted => ({ from, to: withSlot(from, 'watch', family) })
const fixed = (text: string): WidgetDraft['rangeMin'] => ({ kind: 'fixed', text })

describe('going back from a slot', () => {
  it('brings back what it left out, beside what was edited meanwhile', () => {
    const list = titledList()
    const line = onWatch(list, 'accessoryInline')
    expect(beforeSlot({ ...line.to, name: 'New', color: 'live' }, line, TEMPERATURE)).toMatchObject({ name: 'New', color: 'live', title: list.title, bindings: list.bindings })
    const corner = onWatch(list, 'accessoryCorner')
    expect(beforeSlot({ ...corner.to, name: 'New' }, corner, TEMPERATURE)).toEqual({ ...list, name: 'New' })
  })

  it('leaves the values, the title and the style a person changed', () => {
    const line = onWatch(titledList(), 'accessoryInline')
    expect(beforeSlot({ ...line.to, bindings: [HUMIDITY] }, line, TEMPERATURE)).toMatchObject({ bindings: [HUMIDITY], title: titledList().title })
    const wide = onWatch(titledList(), 'accessoryRectangular')
    expect(beforeSlot({ ...wide.to, title: 'Mine' }, wide, TEMPERATURE).title).toBe('Mine')
    const bar = onWatch(withVariant(stationGauge(), 'bar'), 'accessoryCircular')
    expect(beforeSlot({ ...bar.to, name: 'New' }, bar, TEMPERATURE).variant).toBe('bar')
    expect(beforeSlot(withVariant(bar.to, 'full'), bar, TEMPERATURE).variant).toBe('full')
  })

  it('keeps a plain value given another value or style, and a type picked since', () => {
    const line = onWatch(slotGauge('home', 'small'), 'accessoryInline')
    for (const edited of [{ ...line.to, bindings: [HUMIDITY] }, withVariant(line.to, 'trend'), newDraft('w1', 'watch', 'control')]) expect(beforeSlot(edited, line, TEMPERATURE)).toBe(edited)
  })

  it('writes the ends and the zones it brings back in the unit picked meanwhile', () => {
    const inFahrenheit = (slotted: Slotted): WidgetDraft => beforeSlot({ ...slotted.to, unit: '°F' }, slotted, TEMPERATURE)
    const gauge = slotGauge('home', 'small')
    expect(inFahrenheit(onWatch(gauge, 'accessoryInline'))).toMatchObject({ type: 'gauge', unit: '°F', rangeMin: fixed('14'), rangeMax: fixed('104') })
    const zoned: WidgetDraft = { ...withVariant(gauge, 'zones'), zones: [fixed('20')] }
    expect(inFahrenheit(onWatch(zoned, 'accessoryInline'))).toMatchObject({ variant: 'zones', zones: [fixed('68')] })
  })

  it('brings back the unit switches only when none was touched', () => {
    const old = { ...slotValue('home', 'small', 'trend'), showTrendUnit: true }
    const wide = onWatch(old, 'accessoryRectangular')
    expect(beforeSlot({ ...wide.to, name: 'New' }, wide, TEMPERATURE).showTrendUnit).toBe(true)
    expect(beforeSlot({ ...wide.to, ...unitsPatch(true) }, wide, TEMPERATURE)).toMatchObject({ showUnit: true, showTrendUnit: false })
  })
})

describe('the values left out', () => {
  const small: Slotted = (() => {
    const from: WidgetDraft = { ...titledList(), title: '' }
    return { from, to: withSlot(from, 'home', 'small') }
  })()

  it('come back with a style that draws them all, and are told only while there is no room', () => {
    expect(leftOutOf(small.to, small)).toBe(1)
    expect(withRoom(small.to, small)).toBe(small.to)
    const grid = withVariant(small.to, 'grid')
    expect(leftOutOf(grid, small)).toBe(0)
    expect(withRoom(grid, small).bindings).toBe(small.from.bindings)
    expect(leftOutOf(withRoom(grid, small), small)).toBe(0)
  })

  it('stay out once the values are edited', () => {
    const edited = { ...withVariant(small.to, 'grid'), bindings: small.to.bindings.slice(1) }
    expect(withRoom(edited, small)).toBe(edited)
    expect(leftOutOf(edited, small)).toBe(0)
  })

  it('are never a camera', () => {
    const camera: WidgetDraft = { ...newDraft('w1', 'home', 'camera'), bindings: [{ key: 'main', deviceId: 7 }] }
    for (const place of ['lock', 'watch'] as const) {
      const slotted = { from: camera, to: withSlot(camera, place, 'accessoryCircular') }
      expect(leftOutOf(slotted.to, slotted)).toBe(0)
      expect(beforeSlot(slotted.to, slotted, undefined)).toEqual(camera)
    }
  })
})
