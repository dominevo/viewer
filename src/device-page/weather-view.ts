/** A weather source on its page (planning#1422): today's sky and its readings, in the units of the person. */
import type { HeroModel } from '@dominevo/types'
import { vocabTextFor } from '@dominevo/types/client'

import { heroLocale, heroText } from '../hero/hero-view.js'
import '../lib/framework-catalogs.js'
import { DASH, kindRow, type KindContext, type KindPart } from './kind-view.js'
import { get, isNumber } from './page-parts.js'
import { STATION_READINGS } from './station-readings.generated.js'
import { STATION_LEAD, stationValue, type StationField } from './station-view.js'

/** The readings of its web card; each is a dash where the source does not report it. */
const READINGS: readonly StationField[] = ['humidity', 'windSpeed', 'windBearing', 'pressure']

export function weatherView(status: unknown, model: HeroModel, { word, units, language }: KindContext): KindPart | undefined {
  if (status === null) return undefined
  const at = get(status, 'lastFetchedAt')
  const locale = heroLocale(language)
  const words = vocabTextFor(locale)
  const sky = typeof get(status, 'condition') === 'string'
  return {
    headline: stationValue(status, STATION_LEAD, units, language) ?? DASH,
    // The hub's own word for the sky; without one its title is the temperature again.
    subline: sky ? heroText(model.title, locale) : '',
    since: isNumber(at) && at > 0 ? { at, kind: 'updated' } : null,
    groups: [{ key: 'readings', title: word('v2.devicePage.values'), rows: READINGS.map((field) => kindRow(field, words.text(STATION_READINGS[field].label), stationValue(status, field, units, language))) }],
  }
}
