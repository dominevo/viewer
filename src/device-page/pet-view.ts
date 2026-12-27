/**
 * A pet feeder and a pet fountain on their pages (planning#1422). Each command is there only when the device implements it.
 * A feeder that was never read claims no reading and keeps the commands that need none; it is fed only once it is known
 * whether it has one hopper or two.
 */
import type { HeroAction, HeroControl, HeroRow } from '@dominevo/types'

import { CycleSchema, FeederSchema, FountainSchema, implementsMethod, type FeederStatus, type StatusAnswer } from './kind-status.js'
import { CANCEL_FEED_ID } from './command-safety.js'
import { actionControl, blockedRows, DASH, kindRow, percent, same, type FeedView, type KindContext, type KindPart, type KindRow } from './kind-view.js'

const FEEDER = 'pet-feeder'
/** What the feeder takes for one portion, in grams, the step of the web card, and what is offered before it has ever fed. */
const PORTION = { min: 4, max: 200, step: 5, first: 20 } as const
const GRAMS_PER_KG = 1000
const GRAMS_PER_OUNCE = 28.349523125
const ML_PER_LITRE = 1000
const LOW_WATER = 10

const faultOf = (error: string | null): string | null => (error === null || error === '' || error === 'no_error' ? null : error)

type Press = Pick<HeroAction, 'id' | 'icon'> & { readonly cap: string; readonly method: string; readonly label: string; readonly args?: HeroAction['call']['args'] }
const press = ({ id, icon, cap, method, label, args = {} }: Press): HeroAction => ({ id, icon, label: same(label), call: { cap, method, args }, emphasis: 'normal', confirm: null })

interface Switch {
  readonly id: string
  readonly icon: HeroAction['icon']
  readonly cap: string
  readonly method: string
  readonly label: string
  readonly on: boolean | null
}
const toggle = ({ on, ...rest }: Switch): HeroControl => ({ kind: 'toggle', id: rest.id, label: same(rest.label), on, turnOn: press({ ...rest, id: `${rest.id}.on`, args: { on: true } }), turnOff: press({ ...rest, id: `${rest.id}.off`, args: { on: false } }) })

const rowOf = (id: HeroRow['id'], controls: readonly HeroControl[]): readonly HeroRow[] => (controls.length === 0 ? [] : [{ id, icon: 'bone', status: null, controls: [...controls] }])

function feederSettings(status: FeederStatus, answer: StatusAnswer, word: KindContext['word']): readonly HeroControl[] {
  const has = (method: string): boolean => implementsMethod(answer, FEEDER, method)
  const switches: readonly Switch[] = [
    { id: 'feeder.child-lock', icon: 'lock', cap: FEEDER, method: 'setChildLock', label: word('v2.devicePage.feeder.childLock'), on: status.childLock },
    { id: 'feeder.light', icon: 'lightbulb', cap: FEEDER, method: 'setIndicatorLight', label: word('v2.devicePage.feeder.light'), on: status.indicatorLight },
    { id: 'feeder.sound', icon: 'volume-2', cap: FEEDER, method: 'setFeedSound', label: word('v2.devicePage.feeder.sound'), on: status.feedSound },
  ]
  return [
    ...switches.filter((s) => has(s.method)).map(toggle),
    ...(has('setVolume') ? [{ kind: 'slider' as const, id: 'feeder.volume', label: same(word('v2.devicePage.media.volume')), value: status.volume, min: 0, max: Number.MAX_SAFE_INTEGER, step: 1, unit: '', call: { cap: FEEDER, method: 'setVolume', args: {} }, valueArg: 'level' }] : []),
  ]
}

function bowlText(kilograms: number | null, { units, language }: KindContext): string | null {
  if (kilograms === null) return null
  const grams = kilograms * GRAMS_PER_KG
  return units.system === 'imperial' ? `${new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(grams / GRAMS_PER_OUNCE)} oz` : `${Math.round(grams)} g`
}

function lastPortion(status: FeederStatus): string | null {
  const { lastFeedHopper1: last1, lastFeedHopper2: last2 } = status
  return status.lastFeedGrams !== null ? `${status.lastFeedGrams} g` : last1 === null && last2 === null ? null : `${last1 ?? DASH} + ${last2 ?? DASH} g`
}

/** Where a press of minus (-1) or plus (1) takes the portion; `null` = no further that way. */
export function portionStep(grams: number, direction: -1 | 1): number | null {
  const next = Math.min(PORTION.max, Math.max(PORTION.min, grams + direction * PORTION.step))
  return next === grams ? null : next
}

function feederReadings(status: FeederStatus, context: KindContext): readonly KindRow[] {
  const { word } = context
  const food = word('v2.devicePage.feeder.food')
  return [
    ...(status.isDualHopper ? [kindRow('food1', `${food} 1`, percent(status.food1)), kindRow('food2', `${food} 2`, percent(status.food2))] : [kindRow('food', food, percent(status.foodLevel))]),
    kindRow('bowl', word('v2.devicePage.feeder.bowl'), bowlText(status.bowlFood, context)),
    kindRow('lastPortion', word('v2.devicePage.feeder.lastPortion'), lastPortion(status)),
    ...(status.batteryPower === null ? [] : [status.powerSource === 'mains' ? kindRow('backupBattery', word('v2.devicePage.feeder.backupBattery'), percent(status.batteryPower)) : kindRow('battery', word('v2.devicePage.battery'), percent(status.batteryPower))]),
  ]
}

function feederWord({ eating, lowFood, error }: FeederStatus, feeding: boolean): 'fault' | 'feeding' | 'eating' | 'low' | 'ready' {
  if (faultOf(error) !== null) return 'fault'
  return feeding ? 'feeding' : eating ? 'eating' : lowFood ? 'low' : 'ready'
}

const portionOf = (last: number | null): number => Math.min(PORTION.max, Math.max(PORTION.min, last ?? PORTION.first))

function feedOf(known: FeederStatus, held: boolean): FeedView {
  return {
    portions: { grams: portionOf(known.lastFeedGrams), hopper1: portionOf(known.lastFeedHopper1), hopper2: portionOf(known.lastFeedHopper2) },
    min: PORTION.min,
    max: PORTION.max,
    dual: known.isDualHopper,
    held,
    last: lastPortion(known),
    readAt: known.lastFetchedAt > 0 ? known.lastFetchedAt : null,
  }
}

/** `hubFeeds`: the hub says so at the command, before the feeder's own status does. */
export function feederView(raw: unknown, answer: StatusAnswer, context: KindContext, hubFeeds: boolean): KindPart {
  const { word, mayCommand, language } = context
  // Before the first read the hub has only what it keeps itself: the hoppers and the last portions.
  const known = FeederSchema.safeParse(raw).data ?? null
  const status = known !== null && known.lastFetchedAt > 0 ? known : null
  const has = (method: string): boolean => mayCommand && implementsMethod(answer, FEEDER, method)
  const fault = status === null ? null : faultOf(status.error)
  const dispensing = status?.feeding === true
  const feeding = dispensing || hubFeeds
  const cancel = press({ id: CANCEL_FEED_ID, icon: 'square', cap: FEEDER, method: 'cancelFeed', label: word('v2.devicePage.feeder.cancel') })
  const actions = [
    // Not known to be still: it can be stopped as well.
    ...((status === null || feeding) && has('cancelFeed') ? [cancel] : []),
    ...(has('callPet') ? [press({ id: 'feeder.call', icon: 'volume-2', cap: FEEDER, method: 'callPet', label: word('v2.devicePage.feeder.call') })] : []),
    ...(status?.supportsMarkRefilled === true && has('markFoodReplenished') ? [press({ id: 'feeder.refilled', icon: 'package', cap: FEEDER, method: 'markFoodReplenished', label: word('v2.devicePage.feeder.refilled') })] : []),
  ]
  const settings = status === null ? [] : feederSettings(status, answer, word)
  const state = status === null ? (feeding ? 'feeding' : null) : feederWord(status, feeding)
  const power = [...(status?.powerSource === 'mains' ? [word('v2.devicePage.feeder.mains')] : []), ...(status?.status === 'on_batteries' ? [word('v2.devicePage.feeder.onBattery')] : [])]
  return {
    headline: state === null ? DASH : word(`v2.devicePage.feeder.${state}`),
    subline: power.join(' · '),
    problem: fault,
    note: known === null ? word('v2.devicePage.status.unread') : status === null ? word('v2.devicePage.status.never') : status.lowFood && state !== 'low' ? word('v2.devicePage.feeder.low') : null,
    healthy: status !== null && fault === null,
    groups: status === null ? [] : [{ key: 'readings', title: word('v2.devicePage.values'), rows: [...feederReadings(status, context), ...(mayCommand ? [] : blockedRows(settings, word, language))] }],
    rows: rowOf('feeder', [...actions.map(actionControl), ...(mayCommand ? settings : [])]),
    feed: known === null || feeding || !has('feed') ? null : feedOf(known, fault !== null),
    dispensing,
    held: fault === null ? [] : ['feeder.call'],
  }
}

const minutesOf = (seconds: number | null): number | null => (seconds === null ? null : Math.round(seconds / 60))

function cycleControls(answer: StatusAnswer, word: KindContext['word']): readonly HeroControl[] {
  const cap = 'pump-cycle'
  const cycle = CycleSchema.safeParse(answer.status[cap]).data
  if (cycle === undefined) return []
  const minutes = (id: string, method: string, label: string, seconds: number | null): readonly HeroControl[] =>
    implementsMethod(answer, cap, method) ? [{ kind: 'number', id, label: same(word(label)), value: minutesOf(seconds), step: 1, unit: 'min', call: { cap, method, args: {} }, valueArg: 'minutes' }] : []
  return [
    toggle({ id: 'pump-cycle.enabled', icon: 'timer', cap, method: 'setEnabled', label: word('v2.devicePage.fountain.cycle'), on: cycle.enabled }),
    // As on the web card: a pump that runs all the time has no minutes to set.
    ...(cycle.enabled !== true ? [] : [
      ...minutes('pump-cycle.run', 'setOnMinutes', 'v2.devicePage.fountain.run', cycle.onTime),
      ...minutes('pump-cycle.rest', 'setOffMinutes', 'v2.devicePage.fountain.rest', cycle.offTime),
    ]),
  ]
}

export function fountainView(raw: unknown, answer: StatusAnswer, context: KindContext): KindPart | undefined {
  const { word, mayCommand, language } = context
  const status = FountainSchema.safeParse(raw).data
  if (status === undefined) return undefined
  const { waterLevel, waterVolume, empty, pumpRunning, lastFetchedAt } = status
  const fault = faultOf(status.error)
  const state = fault !== null ? 'fault' : empty === true ? 'empty' : pumpRunning === null ? null : pumpRunning ? 'running' : 'stopped'
  const pump = toggle({ id: 'fountain.pump', icon: 'droplets', cap: 'pet-fountain', method: 'setPump', label: word('v2.devicePage.fountain.pump'), on: pumpRunning })
  const switchable = mayCommand && implementsMethod(answer, 'pet-fountain', 'setPump')
  const cycle = cycleControls(answer, word)
  return {
    headline: state === null ? DASH : word(`v2.devicePage.fountain.${state}`),
    problem: fault,
    note: waterLevel !== null && waterLevel <= LOW_WATER && empty !== true ? word('v2.devicePage.fountain.low') : null,
    since: lastFetchedAt > 0 ? { at: lastFetchedAt, kind: 'updated' } : null,
    healthy: fault === null && empty !== true,
    groups: [
      {
        key: 'readings',
        title: word('v2.devicePage.values'),
        rows: [
          kindRow('waterLevel', word('v2.devicePage.fountain.water'), percent(waterLevel)),
          kindRow('waterVolume', word('v2.devicePage.fountain.volume'), waterVolume === null ? null : `${new Intl.NumberFormat(language).format(Math.round(waterVolume * ML_PER_LITRE))} mL`),
          ...(switchable ? [] : blockedRows([pump], word, language)),
          ...(mayCommand ? [] : blockedRows(cycle, word, language)),
        ],
      },
    ],
    rows: [...rowOf('fountain', switchable ? [pump] : []), ...rowOf('pump-cycle', mayCommand ? cycle : [])],
  }
}
