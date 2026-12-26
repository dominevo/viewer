/**
 * What the designer writes, handed to the native renderer's tests (planning#1617): every design below is compared with its
 * file under `modules/push-kit/ios/Tests/Fixtures/designer/`, which Swift decodes, reads and draws. A tree changed here
 * fails until the file is written again (`npx vitest run -u <this file>`), and Swift then judges the new one.
 */
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { WidgetDesignSchema } from '@dominevo/types/client'

import { OUTDOOR_ID, STATION_ID, deviceEnd, everyFormat, stationGauge, titledList, todayGauge } from '../fixtures/designer-fixtures.js'
import { usesToday } from '../today-ends.js'
import type { WidgetPlace } from '../create-flow.js'
import { designFromDraft, newDraft, withVariant, type DraftRangeEnd, type WidgetDraft } from '../widget-draft.js'

const DIR = join(__dirname, '../../../../modules/push-kit/ios/Tests/Fixtures/designer')
const fixed = (text: string): DraftRangeEnd => ({ kind: 'fixed', text })
const at = (place: WidgetPlace, draft: WidgetDraft): WidgetDraft => everyFormat(draft, place)
const station = stationGauge()
const zoned: WidgetDraft = { ...withVariant(station, 'zones'), zones: [deviceEnd(STATION_ID, 'weather-station', 'dewPoint'), fixed('15')] }
const VALUE: WidgetDraft = { ...everyFormat(newDraft('w1', 'watch', 'value')), name: station.name, bindings: station.bindings }

const LINE: WidgetDraft = { ...everyFormat(newDraft('w1', 'watch', 'line')), name: station.name, bindings: station.bindings }
const LONG_NAME = 'Temperature on the north balcony'
const untitled = (count: number): WidgetDraft => ({ ...titledList(count), title: '' })

const coloured: WidgetDraft = { ...station, ringFill: 'all' }
const GREEN_TO_RED: WidgetDraft['scale'] = { mode: 'gradient', from: 'success', mid: 'warning', to: 'danger' }

const DESIGNS: Readonly<Record<string, WidgetDraft>> = {
  'watch-ring': station,
  'watch-ring-two-devices': { ...station, rangeMax: deviceEnd(OUTDOOR_ID, 'numeric-sensor', 'value') },
  'watch-ring-fixed': { ...station, rangeMin: fixed('-10'), rangeMax: fixed('40') },
  'watch-ring-range-unit': { ...station, showRangeUnit: true },
  'watch-ring-coloured': coloured,
  'watch-ring-coloured-scale': { ...coloured, scale: GREEN_TO_RED },
  'home-ring-coloured': at('home', { ...coloured, scale: GREEN_TO_RED }),
  'watch-full': withVariant(station, 'full'),
  'watch-bar': withVariant(station, 'bar'),
  'watch-zones': zoned,
  'watch-stack': withVariant(station, 'stack'),
  'watch-value': VALUE,
  'watch-value-no-unit': { ...VALUE, showUnit: false },
  'watch-value-today': { ...VALUE, showToday: true },
  'home-value-today': at('home', { ...VALUE, showToday: true }),
  'watch-trend': withVariant(VALUE, 'trend'),
  'watch-line': LINE,
  'watch-area': withVariant(LINE, 'area'),
  'watch-bars': withVariant(LINE, 'bars'),
  'watch-extremes': withVariant(LINE, 'extremes'),
  'home-extremes': at('home', withVariant(LINE, 'extremes')),
  'watch-full-icon': { ...withVariant(station, 'full'), icon: 'thermometer' },
  'watch-ring-long-name': { ...station, name: LONG_NAME },
  'watch-stack-long-name': { ...withVariant(station, 'stack'), name: LONG_NAME },
  'watch-list-plain': untitled(4),
  'watch-list-grid-plain': withVariant(untitled(4), 'grid'),
  'home-value': at('home', VALUE),
  'home-trend': at('home', withVariant(VALUE, 'trend')),
  'home-trend-no-unit': { ...at('home', withVariant(VALUE, 'trend')), showUnit: false },
  'home-value-icon': at('home', { ...VALUE, icon: 'thermometer' }),
  'home-ring': at('home', station),
  'home-bar': at('home', withVariant(station, 'bar')),
  'home-zones': at('home', zoned),
  'home-stack': at('home', withVariant(station, 'stack')),
  'home-stack-icon': at('home', { ...withVariant(station, 'stack'), icon: 'thermometer' }),
  'watch-ring-today': todayGauge(),
  'watch-stack-today': withVariant(todayGauge(), 'stack'),
  'watch-list': titledList(),
  'watch-list-grid': withVariant(titledList(), 'grid'),
  'home-ring-today': at('home', todayGauge()),
  'home-list': at('home', titledList()),
  'home-list-two': at('home', titledList(2)),
  'home-list-grid': at('home', withVariant(titledList(), 'grid')),
  'home-stack-range-unit': at('home', { ...withVariant(station, 'stack'), showRangeUnit: true }),
}

/** Whether the installed `@dominevo/types` has the day's extremes as a range end: from its first release that does, these run too. */
const KNOWS_TODAY = WidgetDesignSchema.safeParse(designFromDraft(todayGauge())).success

describe('the designs Swift draws', () => {
  it.each(Object.entries(DESIGNS))('%s is what the designer writes, and the hub keeps all of it', async (name, draft) => {
    const design = designFromDraft(draft)
    // The hub's schema drops what it does not know: every source, end and node must come back as written.
    if (KNOWS_TODAY || !usesToday(draft)) expect(WidgetDesignSchema.parse(design)).toEqual(design)
    await expect(`${JSON.stringify(design, null, 2)}\n`).toMatchFileSnapshot(join(DIR, `${name}.json`))
  })

  it('a value and the three rows draw an icon only when the person picked one', () => {
    const icons = (draft: WidgetDraft): boolean => JSON.stringify(designFromDraft(draft).sizes.medium).includes('design.icon')
    expect(icons(DESIGNS['home-stack'] ?? station)).toBe(false)
    expect(icons(DESIGNS['home-stack-icon'] ?? station)).toBe(true)
    expect(icons(DESIGNS['home-value'] ?? station)).toBe(false)
    expect(icons(DESIGNS['home-value-icon'] ?? station)).toBe(true)
    expect(JSON.stringify(designFromDraft(at('home', { ...VALUE, variant: 'trend' })).sizes)).not.toContain('design.icon')
  })

  it('writes one source for the value and one for each device end, of one device or of two', () => {
    const sources = (draft: WidgetDraft): readonly string[] => designFromDraft(draft).sources.map((s) => `${s.key} ${String(s.deviceId)} ${String(s.path)}`)
    expect(sources(station)).toEqual(['main 7 temperature', 'min 7 temperatureMin', 'max 7 temperatureMax'])
    expect(sources(DESIGNS['watch-ring-two-devices'] ?? station)).toEqual(['main 7 temperature', 'min 7 temperatureMin', 'max 9 value'])
    expect(designFromDraft(station).sources[0]?.range).toEqual({ min: { kind: 'source', key: 'min' }, max: { kind: 'source', key: 'max' } })
  })
})
