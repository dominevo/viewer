/**
 * page-parts — the parts a newer hub sends for the device page alone, in the hero model's `page` (planning#1422). The
 * published types do not declare the field yet, so each part is read and checked here. `undefined` = the hub has not said:
 * `native-page` then keeps the web card, so a person never loses what only that card can do.
 */
import type { HeroAction, HeroModel } from '@dominevo/types'

import { isHeroText } from '../hero/hero-parse.js'

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null

function partOf(model: HeroModel, name: string): unknown {
  const page: unknown = Reflect.get(model, 'page')
  return isObject(page) ? Reflect.get(page, name) : undefined
}

const CONFIRMS: readonly unknown[] = [null, 'press', 'off-while-running']

function isHeroAction(value: unknown): value is HeroAction {
  if (!isObject(value)) return false
  const call: unknown = Reflect.get(value, 'call')
  return (
    typeof Reflect.get(value, 'id') === 'string' &&
    typeof Reflect.get(value, 'icon') === 'string' &&
    isHeroText(Reflect.get(value, 'label')) &&
    CONFIRMS.includes(Reflect.get(value, 'confirm')) &&
    isObject(call) &&
    typeof Reflect.get(call, 'cap') === 'string' &&
    typeof Reflect.get(call, 'method') === 'string' &&
    isObject(Reflect.get(call, 'args'))
  )
}

/** The switch cuts and restores its own output in one command; `null` = the hub says it cannot. */
export function statedPowerCycle(model: HeroModel): HeroAction | null | undefined {
  const part = partOf(model, 'powerCycle')
  return part === null || isHeroAction(part) ? part : undefined
}

/** Since when the device's own switch is on or off; `null` = not known, or its state is not. */
export function statedPowerSince(model: HeroModel): number | null {
  if (model.ownPower?.source !== 'switch' || model.ownPower.on === null) return null
  const at = partOf(model, 'since')
  return typeof at === 'number' && at > 0 ? at : null
}
