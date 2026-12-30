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

export function contentOf(slice: unknown): string | null {
  if (typeof slice !== 'object' || slice === null) return null
  return JSON.stringify(slice, (key, value: unknown) => (key === READ_AT ? undefined : value))
}

/** The contact a lock's page also follows. */
function doorOf(model: HeroModel): readonly number[] {
  const id = statedLock(model)?.door?.deviceId
  return typeof id === 'number' ? [id] : []
}

export type HeroPagesOf = (event: unknown) => readonly number[]

/**
 * `models` answers the models held now. One instance per connection: it remembers the last content of each slice a held
 * page follows, and forgets it with the page. Kept longer, a page opened later would skip the event that brings an old
 * content back.
 */
export function createHeroPagesOf(models: () => readonly HeroModel[]): HeroPagesOf {
  let last: ReadonlyMap<number, ReadonlyMap<string, string>> = new Map()
  return (event) => {
    const held = models()
    const followed = new Set(held.flatMap((m) => [m.deviceId, ...doorOf(m)]))
    last = new Map([...last].filter(([id]) => followed.has(id)))
    const deviceId = readEventField(event, 'deviceId')
    if (typeof deviceId !== 'number' || !followed.has(deviceId)) return []
    const pages = [...new Set(held.filter((m) => m.deviceId === deviceId || doorOf(m).includes(deviceId)).map((m) => m.deviceId))]
    const content = contentOf(readEventField(event, 'slice'))
    if (content === null) return pages
    const capName = String(readEventField(event, 'capName'))
    const slices = last.get(deviceId) ?? new Map<string, string>()
    if (slices.get(capName) === content) return []
    last = new Map([...last, [deviceId, new Map([...slices, [capName, content]])]])
    return pages
  }
}
