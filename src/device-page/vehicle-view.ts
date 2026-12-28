/**
 * A vehicle on its page (planning#1422): how far it still goes, and what it reports of itself. Only the fields the hub has a
 * name for are drawn; its doors, its windows, its sunroof, its tyres, its
 * odometer and the voltage of its 12 V battery have none yet. Its lock and its climate are devices
 * of their own. The refresh its capability takes is not offered: the web card has none, and each one spends the car's quota.
 */
import { withUnit } from './adjust-model.js'
import { fieldName } from './history/cap-words.js'
import { VehicleSchema } from './kind-schemas.js'
import { DASH, kindRow, percent, type KindContext, type KindPart } from './kind-view.js'
import type { Reading } from './page-parts.js'

const CAP = 'vehicle'
/** The hub counts a distance in metres. */
const KILOMETRES: Reading = { unit: 'km', scale: 0.001, offset: 0 }
const MILES: Reading = { unit: 'mi', scale: 1 / 1609.344, offset: 0 }

export function vehicleView(status: unknown, { word, units, language }: KindContext): KindPart | undefined {
  const read = VehicleSchema.safeParse(status)
  if (!read.success) return undefined
  const { range, engineOn, trunkOpen, hoodOpen, auxBatteryLevel, reportedAt } = read.data
  const { unit, scale } = units.system === 'imperial' ? MILES : KILOMETRES
  const name = (field: string): string => fieldName(CAP, field, language)
  const yesNo = (value: boolean | null): string | null => (value === null ? null : word(value ? 'v2.devicePage.charts.yes' : 'v2.devicePage.charts.no'))
  return {
    headline: range === null ? DASH : withUnit(new Intl.NumberFormat(language, { maximumFractionDigits: 0 }).format(range * scale), unit),
    subline: name('range'),
    since: reportedAt === null || reportedAt <= 0 ? null : { at: reportedAt, kind: 'updated' },
    groups: [
      {
        key: 'vehicle',
        title: word('v2.devicePage.values'),
        rows: [
          kindRow('engineOn', name('engineOn'), yesNo(engineOn)),
          kindRow('trunkOpen', name('trunkOpen'), yesNo(trunkOpen)),
          kindRow('hoodOpen', name('hoodOpen'), yesNo(hoodOpen)),
          kindRow('auxBatteryLevel', name('auxBatteryLevel'), percent(auxBatteryLevel)),
        ],
      },
    ],
  }
}
