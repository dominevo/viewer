/**
 * stated-fields — what a newer hub states on the hero model beside the parts every hub sends (planning#1422): the faults
 * of the device, since when it is offline, and the question a slider asks. A hub that does not send a field, or sends it
 * unreadable, has stated nothing: the page then says nothing of it, and `command-safety` alone decides what asks.
 */
import type { HeroModel, HeroText } from '@dominevo/types'

import { isHeroText } from '../hero/hero-parse.js'
import type { ValueControl } from './hero-args.js'

/**
 * What a tile or a detail says, by its name in the hub's vocabulary: the control it repeats, or the quantity it reads.
 * An older hub names it by its label alone; then nothing is known to repeat it, and it is drawn.
 */
export function statedId(part: object): string | null {
  const id: unknown = Reflect.get(part, 'id')
  return typeof id === 'string' ? id : null
}

/** The voltage of the battery, which some devices report beside its level or alone. */
export function statedVolts(badge: object): number | null {
  const volts: unknown = Reflect.get(badge, 'volts')
  return typeof volts === 'number' && Number.isFinite(volts) ? volts : null
}

/** The words of the device's faults, the main one first. */
export function statedFaults(model: HeroModel): readonly HeroText[] {
  const faults: unknown = Reflect.get(model, 'faults')
  if (!Array.isArray(faults)) return []
  return faults.flatMap((fault: unknown): readonly HeroText[] => {
    const label: unknown = typeof fault === 'object' && fault !== null ? Reflect.get(fault, 'label') : null
    return isHeroText(label) ? [label] : []
  })
}

/** Since when the device is offline; `null` = it is not, or the hub does not know. */
export function statedOfflineSince(model: HeroModel): number | null {
  const at: unknown = model.state === 'offline' ? Reflect.get(model, 'offlineSince') : null
  return typeof at === 'number' && at > 0 ? at : null
}

/** Whether the hub says that setting this control asks first, in whichever word it says it. */
export function statedToAsk(control: ValueControl): boolean {
  return typeof Reflect.get(control, 'confirm') === 'string'
}
