/** A device made of parts, on its page (planning#1422): how many of them are reached, and each of them in the hub's order. */
import { CONTAINER_PARTS } from './kind-reads.js'
import { ContainerPartsSchema } from './kind-schemas.js'
import type { StatusAnswer } from './kind-status.js'
import { kindRow, type KindContext, type KindPart } from './kind-view.js'

/** The web card's own bar for a low battery. */
export const LOW_BATTERY = 20

export function containerView(answer: StatusAnswer, { word }: KindContext): KindPart {
  const say = (key: string, values?: Readonly<Record<string, number>>): string => word(`v2.devicePage.container.${key}`, values)
  const parsed = ContainerPartsSchema.safeParse(answer.status[CONTAINER_PARTS])
  if (!parsed.success) return { headline: '', note: say('unread'), groups: [] }
  const parts = parsed.data
  const online = parts.filter((part) => part.online).length
  const offline = parts.length - online
  // One level that is not known leaves the count unknown: what was read would pass for all of it.
  const low = parts.some(({ battery }) => battery === null) ? null : parts.filter(({ battery }) => typeof battery === 'number' && battery < LOW_BATTERY).length
  return {
    headline: say('summary', { online, total: parts.length }),
    look: offline > 0 || (low ?? 0) > 0 ? { state: 'on', tone: 'warning' } : { state: parts.length === 0 ? 'idle' : 'on', tone: parts.length === 0 ? 'muted' : 'success' },
    groups: [{ key: 'parts', title: say('parts'), rows: [kindRow('online', say('online'), String(online)), kindRow('offline', say('offline'), String(offline)), kindRow('lowBattery', say('lowBattery'), low === null ? null : String(low))] }],
    parts,
  }
}
