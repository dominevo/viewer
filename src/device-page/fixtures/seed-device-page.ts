// i18n-ok-file: invented answers for the screenshots of the device page; never shown to an operator
/** Puts in the cache what a hub would answer about one sample device, under the keys the page's own hooks read. */
import type { QueryClient } from '@tanstack/react-query'
import type { HeroModel } from '@dominevo/types'

import type { PowerSourceStatus } from '../../data/power-source.js'
import { powerSourceKey } from '../../data/use-power-source.js'
import type { ConsumableDetail } from '../use-consumables.js'

const DAY = 86_400_000

const details = (now: number): Readonly<Record<string, ConsumableDetail>> => ({
  anode: { key: 'anode', status: 'replace', resettable: true, lastResetAt: now - 400 * DAY, remaining: { kind: 'duration', value: 14 * 86_400 } },
  filter: { key: 'filter', status: 'ok', resettable: true, lastResetAt: now - 90 * DAY, remaining: { kind: 'duration', value: 160 * 86_400 } },
  brush: { key: 'brush', status: 'ok', resettable: true, lastResetAt: null, remaining: { kind: 'duration', value: 190 * 3600 } },
})

export function seedDevicePage(client: QueryClient, model: HeroModel, now: number): void {
  const id = model.deviceId
  client.setQueryData(['v2', 'hero', 'model', String(id), true], model)
  if (model.powerSupply !== null) {
    const power: PowerSourceStatus = { linked: true, switchName: 'Sample plug', switchOn: model.powerSupply.on, switchOnline: true, switchSettable: true, restartInProgress: false }
    client.setQueryData(powerSourceKey(id), power)
  }
  if (model.timedRun !== null) client.setQueryData(['v2', 'cap-status', 'timedRun', id], { activeUntil: null, quickRun: model.timedRun.quickRun })
  if (model.consumables !== null) {
    const known = details(now)
    client.setQueryData(['v2', 'cap-status', 'consumables', id], model.consumables.items.flatMap((item) => known[item.key] ?? []))
  }
}
