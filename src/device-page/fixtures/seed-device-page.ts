// i18n-ok-file: invented answers for the screenshots of the device page; never shown to an operator
/** Puts in the cache what a hub would answer about one sample device, under the keys the page's own hooks read. */
import type { QueryClient } from '@tanstack/react-query'
import type { HeroModel } from '@dominevo/types'

import type { PowerSourceStatus } from '../../data/power-source.js'
import type { NcAlarmLive, NcAlarmStatus } from '../../data/nc-alarm.js'
import { ALARM_STATUS_KEY } from '../../data/use-nc-alarm.js'
import { powerSourceKey } from '../../data/use-power-source.js'
import { DEVICE_PAST_ROOT } from '../history/past-keys.js'
import { lastDays, windowBefore, windowOf } from '../history/charts/chart-window.js'
import { parseHistory, parseSeries } from '../history/charts/series.js'
import { readKey } from '../history/charts/use-charts.js'
import { statedAlarm } from '../alarm-part.js'
import { parseOperations } from '../history/operation-parse.js'
import { parseRuns } from '../history/run-model.js'
import type { ConsumableDetail } from '../use-consumables.js'
import { samplePast, sampleRuns } from './past-operations.js'
import { bindingsKey, kindStatusKey } from '../kind-status.js'
import { recordedSeries, sampleAnswer } from './kind-models.js'
import { rawSeries, sampleHistory } from './past-values.js'

const DAY = 86_400_000

const details = (now: number): Readonly<Record<string, ConsumableDetail>> => ({
  anode: { key: 'anode', status: 'replace', resettable: true, lastResetAt: now - 400 * DAY, remaining: { kind: 'duration', value: 14 * 86_400 } },
  filter: { key: 'filter', status: 'ok', resettable: true, lastResetAt: now - 90 * DAY, remaining: { kind: 'duration', value: 160 * 86_400 } },
  brush: { key: 'brush', status: 'ok', resettable: true, lastResetAt: null, remaining: { kind: 'duration', value: 190 * 3600 } },
})

/** An armed sample is the hub's own panel, leaving one device out and ignoring another; any other sample is not. */
function alarmStatus(model: HeroModel, now: number): NcAlarmStatus {
  if (statedAlarm(model)?.activity !== 'armed') return { deviceId: null, live: null }
  const live: NcAlarmLive = {
    state: 'armed_away',
    targetMode: 'away',
    availableModes: ['home', 'away'],
    openings: [],
    exclusions: [{ deviceId: 71, name: 'Sample window', phase: 'open' }],
    bypassedInputs: [{ ruleId: 'r-1', ruleName: 'Sample rule', deviceId: 72, name: 'Sample door', since: now, dropped: 2 }],
  }
  return { deviceId: model.deviceId, live }
}

export function seedDevicePage(client: QueryClient, model: HeroModel, now: number): void {
  const id = model.deviceId
  client.setQueryData(['v2', 'hero', 'model', String(id), true], model)
  if (model.powerSupply !== null) {
    const power: PowerSourceStatus = { linked: true, switchName: 'Sample plug', switchOn: model.powerSupply.on, switchOnline: true, switchSettable: true, restartInProgress: false }
    client.setQueryData(powerSourceKey(id), power)
  }
  if (statedAlarm(model) !== undefined) client.setQueryData(ALARM_STATUS_KEY, alarmStatus(model, now))
  const answer = sampleAnswer(model, now)
  if (answer !== null) {
    client.setQueryData(kindStatusKey(id, model.type), answer)
    client.setQueryData(bindingsKey(id), answer.methods)
  }
  if (model.timedRun !== null) client.setQueryData(['v2', 'cap-status', 'timedRun', id], { activeUntil: null, quickRun: model.timedRun.quickRun })
  if (model.consumables !== null) {
    const known = details(now)
    client.setQueryData(['v2', 'cap-status', 'consumables', id], model.consumables.items.flatMap((item) => known[item.key] ?? []))
  }
  client.setQueryData([...DEVICE_PAST_ROOT, 'operations', id], { pages: [parseOperations(samplePast(now))], pageParams: [null] })
  client.setQueryData([...DEVICE_PAST_ROOT, 'runs', id], { pages: [parseRuns(sampleRuns(now))], pageParams: [null] })
  const recorded = recordedSeries(id).map(({ key, kind, ...more }) => rawSeries(String(key), String(kind), { ...more, firstTs: now - 60 * DAY, lastTs: now }))
  for (const language of ['it-IT', 'en-GB', 'en-US']) client.setQueryData([...DEVICE_PAST_ROOT, 'series', id, language], parseSeries(recorded, language, language === 'it-IT' ? 'Energia' : 'Energy'))
  for (const series of parseSeries(recorded, 'en', 'Energy') ?? []) {
    for (const period of ['day', 'week', 'month', 'custom'] as const) {
      const window = windowOf(period, now, lastDays(now, 3))
      for (const w of [window, windowBefore(window)]) client.setQueryData(readKey(id, series, w), parseHistory(sampleHistory(series.key, w.from, w.to), series.scope))
    }
  }
  client.setQueryData([...DEVICE_PAST_ROOT, 'names'], { actions: new Map([['a-1', 'Evening off']]), blocks: new Map(), addons: new Map() })
}
