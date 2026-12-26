/**
 * hero-live — which open device pages one `device.state-changed` event reads again (planning#1422).
 *
 * A page follows its own device, and a lock's page also the contact its model names as its door: that contact's event
 * carries the contact's id, not the lock's. Whoever may not see the contact gets no id from the hub, so nothing here tells
 * them of it. A slice that changed only in when it was read says nothing new: reading the page for it could make the hub
 * read the device, and the page would follow its own echo.
 */
import type { HeroModel } from '@dominevo/types'

import { statedLock } from '../device-page/page-parts.js'
import { readEventField } from './device-status-event.js'

/** When the hub last read the device; the one field of a slice that is not about the device. */
const READ_AT = 'lastFetchedAt'

function contentOf(slice: unknown): string | null {
  if (typeof slice !== 'object' || slice === null) return null
  return JSON.stringify(slice, (key, value: unknown) => (key === READ_AT ? undefined : value))
}

export type HeroPagesOf = (event: unknown) => readonly number[]

/** `models` answers the models held now. One instance per connection: it remembers the last content of each open slice. */
export function createHeroPagesOf(models: () => readonly HeroModel[]): HeroPagesOf {
  let last: ReadonlyMap<string, string> = new Map()
  return (event) => {
    const deviceId = readEventField(event, 'deviceId')
    if (typeof deviceId !== 'number') return []
    const pages = [...new Set(models().filter((m) => m.deviceId === deviceId || statedLock(m)?.door?.deviceId === deviceId).map((m) => m.deviceId))]
    if (pages.length === 0) return []
    const content = contentOf(readEventField(event, 'slice'))
    if (content === null) return pages
    const slot = `${deviceId}:${String(readEventField(event, 'capName'))}`
    if (last.get(slot) === content) return []
    last = new Map([...last, [slot, content]])
    return pages
  }
}
