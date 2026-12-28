// i18n-ok-file: invented answers for the screenshots of the device page; never shown to an operator
/** Puts in the cache what a hub would answer about one sample device, under the keys the page's own hooks read. */
import type { QueryClient } from '@tanstack/react-query'
import type { HeroModel, HeroRowModel } from '@dominevo/types'

import type { PowerSourceStatus } from '../../data/power-source.js'
import type { NcAlarmLive, NcAlarmStatus } from '../../data/nc-alarm.js'
import { ALARM_STATUS_KEY } from '../../data/use-nc-alarm.js'
import { powerSourceKey } from '../../data/use-power-source.js'
import { DEVICE_PAST_ROOT } from '../history/past-keys.js'
import { lastDays, midnight, windowBefore, windowOf } from '../history/charts/chart-window.js'
import { parseHistory, parseSeries } from '../history/charts/series.js'
import { readKey } from '../history/charts/use-charts.js'
import { statedAlarm } from '../alarm-part.js'
import { parseOperations } from '../history/operation-parse.js'
import { parseRuns } from '../history/run-model.js'
import type { ConsumableDetail } from '../use-consumables.js'
import { samplePast, sampleRuns } from './past-operations.js'
import { GATEWAY_LINK } from '../kind-reads.js'
import { bindingsKey, kindStatusKey } from '../kind-status.js'
import { MOTION_ROW } from '../native-page.js'
import { earlierSamples, recordedSeries, sampleAnswer } from './kind-models.js'
import { CONTAINER_CHILDREN, linkedPump } from './status-answers.js'
import { dayFields, energyDayKey } from '../use-energy-day.js'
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

/** What the hub's rows say of the parts of the container: one that is on, one that reads, one that is not reached. */
function partRows(container: HeroModel): ReadonlyMap<number, HeroRowModel> {
  const base = { stateAssumed: false, scene: container.scene, primary: null, timedRun: null }
  const [socket, thermometer, contact] = CONTAINER_CHILDREN
  return new Map<number, HeroRowModel>([
    [socket.id, { ...base, deviceId: socket.id, name: socket.name, type: socket.type, state: 'on', look: { ...container.look, tone: 'primary', icon: 'plug' }, statusLine: [{ en: 'On', it: 'Acceso' }], trailing: null }],
    [thermometer.id, { ...base, deviceId: thermometer.id, name: thermometer.name, type: thermometer.type, state: 'idle', look: { ...container.look, tone: 'muted', icon: 'thermometer' }, statusLine: [{ en: '21.4°C', it: '21,4°C' }], trailing: null }],
    [contact.id, { ...base, deviceId: contact.id, name: contact.name, type: contact.type, state: 'offline', look: { ...container.look, tone: 'muted', icon: 'app-window' }, statusLine: [{ en: 'Offline', it: 'Offline' }], trailing: null }],
  ])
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
    client.setQueryData(kindStatusKey(id, model.type), { ...answer, status: { ...answer.status, ...(model.type === 'gateway' ? { [GATEWAY_LINK]: { link: null } } : {}) } })
    if (model.type === 'gateway') client.setQueryData(kindStatusKey(id, model.type, true), answer)
    client.setQueryData(bindingsKey(id), answer.methods)
  } else if (model.rows.some((row) => row.id === MOTION_ROW)) {
    client.setQueryData(bindingsKey(id), new Map([[MOTION_ROW, null]]))
  }
  if (model.type === 'container') {
    const ids = CONTAINER_CHILDREN.map((part) => part.id)
    for (const canActuate of [true, false]) client.setQueryData(['v2', 'hero', 'rows', ids, canActuate], { byId: partRows(model) })
  }
  if (model.type === 'container') {
    const sensor = earlierSamples().get('sensor')
    const [, thermometer] = CONTAINER_CHILDREN
    if (sensor !== undefined) client.setQueryData(['v2', 'hero', 'model', String(thermometer.id), true], { ...sensor, deviceId: thermometer.id, name: thermometer.name })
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
    for (const days of [0, 1]) {
      const day = midnight(now, -days)
      const w = windowOf('custom', now, { first: day, last: day })
      client.setQueryData(readKey(id, series, w), parseHistory(sampleHistory(series.key, w.from, w.to), series.scope))
    }
    for (const period of ['day', 'week', 'month', 'custom'] as const) {
      const window = windowOf(period, now, lastDays(now, 3))
      for (const w of [window, windowBefore(window)]) client.setQueryData(readKey(id, series, w), parseHistory(sampleHistory(series.key, w.from, w.to), series.scope))
    }
  }
  if (model.type === 'energy-system') {
    const { from, to } = windowOf('custom', now, { first: midnight(now, -1), last: midnight(now, -1) })
    const fields = dayFields(parseSeries(recorded, 'en', 'Energy') ?? [])
    const results = Object.fromEntries(fields.map((field) => [field, sampleHistory(`cap:energy-system.${field}`, from, to)]))
    client.setQueryData(energyDayKey(id, linkedPump.deviceId, from, fields), { results, pump: { thermalKwh: 34.2, electricalKwh: 8.6 } })
  }
  client.setQueryData([...DEVICE_PAST_ROOT, 'names'], { actions: new Map([['a-1', 'Evening off']]), blocks: new Map(), addons: new Map() })
}
