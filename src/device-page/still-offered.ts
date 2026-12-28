/**
 * still-offered — whether what a person was asked about can still be sent when the answer comes (planning#1422). A question
 * stays open for as long as the person likes, and the device moves on meanwhile: a restart asked of a running workload that
 * stopped since would start it. The page as it is now decides, by what it draws and what it holds.
 */
import type { HeroAction, HeroCall } from '@dominevo/types'

import { BAND_ID } from './climate-part.js'
import type { PageView } from './page-model.js'

/** One control of the page, under every id it is held by, and what a press of it sends. */
interface Offer {
  readonly ids: readonly string[]
  readonly sends: string
}

const wholeCall = ({ cap, method, args }: HeroCall): string => JSON.stringify([cap, method, args])
/** The value is the person's; the rest of its arguments may follow the device. */
const commandOf = ({ cap, method }: HeroCall): string => JSON.stringify([cap, method])
const offerOf = (action: HeroAction, ...ids: readonly string[]): Offer => ({ ids: [action.id, ...ids], sends: wholeCall(action.call) })

function offersOf(view: PageView): readonly Offer[] {
  const { power, siren, climate, seek, alarm } = view
  const band = climate?.bandSettable === true ? (climate.part.band?.call ?? null) : null
  return [
    ...(power === null ? [] : [...(power.on === true ? [] : [offerOf(power.turnOn)]), ...(power.on === false ? [] : [offerOf(power.turnOff)])]),
    ...view.actions.flatMap(({ actions }) => actions.map((action) => offerOf(action))),
    ...(siren?.actions ?? []).map((action) => offerOf(action)),
    ...(alarm?.modes ?? []).map(({ action }) => offerOf(action)),
    ...view.swatches.map(({ action }) => offerOf(action)),
    ...view.adjustments.flatMap(({ controls }) => controls).flatMap((c) => (c.kind === 'toggle' ? [...(c.on === true ? [] : [offerOf(c.turnOn, c.id)]), ...(c.on === false ? [] : [offerOf(c.turnOff, c.id)])] : [{ ids: [c.id], sends: commandOf(c.call) }])),
    ...[climate?.target ?? null, seek?.movable === true ? seek.control : null].flatMap((c) => (c === null ? [] : [{ ids: [c.id], sends: commandOf(c.call) }])),
    ...(band === null ? [] : [{ ids: [BAND_ID], sends: commandOf(band) }]),
  ]
}

/**
 * `id` is the control that was pressed, by the id of its action where it has one. What the page's view does not list is only
 * looked up among what is held: a feed is no part of the view, so the page holds it while there is none to give
 * (`DevicePage.tsx`), and an axis is never asked for.
 */
export function isStillOffered(id: string, asked: PageView, now: PageView, held: ReadonlySet<string>): boolean {
  if (now.offline || held.has(id)) return false
  const had = offersOf(asked).find(({ ids }) => ids[0] === id)
  if (had === undefined) return true
  const has = offersOf(now).find(({ ids, sends }) => ids[0] === id && sends === had.sends)
  return has !== undefined && !has.ids.some((own) => held.has(own))
}
