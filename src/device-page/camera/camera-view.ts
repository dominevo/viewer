/**
 * camera-view — what the page of a camera says (planning#1422), from the hub's model and from what the model does not have:
 * whether it is switched off, whether it sleeps, and how many of its functions are off. Pure.
 *
 * One state is said, the first that is true: switched off, not reachable, ringing, motion, asleep, no motion. What has not
 * been answered is never said: the sleep of a camera nobody has answered about reads as "no motion", not as "awake".
 */
import type { HeroModel } from '@dominevo/types'

import type { Translate } from '../../data/export-format.js'
import type { DeviceTone } from '../../hero/device-tone.js'
import { heroText, type HeroLocale } from '../../hero/hero-view.js'
import { sinceText } from '../age.js'
import type { PageView, ValueRow } from '../page-model.js'

export type CameraState = 'off' | 'offline' | 'ringing' | 'motion' | 'asleep' | 'clear'

export interface CameraFacts {
  /** An administrator took it out of service. */
  readonly disabled: boolean
  /** A battery camera that sleeps, as the snapshot service says. */
  readonly asleep: boolean
  /** How many of its functions are off; `null` = not read. */
  readonly functionsOff: number | null
  readonly admin: boolean
  readonly now: number
}

export interface CameraView {
  readonly state: CameraState
  readonly title: string
  readonly subtitle: string
  readonly tone: DeviceTone
  readonly lit: boolean
  /** One line under the buttons: what pressing them does, or when live is back. */
  readonly hint: string | null
  readonly functionsOff: string | null
  /** A new picture can be asked for. */
  readonly mayRefresh: boolean
  readonly values: readonly ValueRow[]
}

/** How long the hub says a doorbell rings; no event marks the end, so the page asks again after it. */
export const RINGING_MS = 30_000

const DOORBELL = 'doorbell'
const MOTION_VALUE = 'measure-motion'
const LINK_VALUE = 'link'

const motionOf = (model: HeroModel): NonNullable<HeroModel['measurements']>[number] | undefined => model.measurements?.find((m) => m.quantity === 'motion')

/** The hub gives the headline to the doorbell; only while it rings is the device also on. */
const saysDoorbell = (model: HeroModel): boolean => model.provenance.some((part) => part.partId === 'state' && part.cap === DOORBELL)

function stateOf(model: HeroModel, { disabled, asleep }: CameraFacts): CameraState {
  if (disabled) return 'off'
  if (model.state === 'offline') return 'offline'
  if (model.state === 'on' && saysDoorbell(model)) return 'ringing'
  if (motionOf(model)?.level === 1) return 'motion'
  return asleep ? 'asleep' : 'clear'
}

function titleOf(state: CameraState, model: HeroModel, locale: HeroLocale, t: Translate): string {
  if (state === 'off') return t('v2.devicePage.camera.off')
  if (state === 'asleep') return t('v2.statusDetail.value.sleeping')
  if (state === 'offline' || state === 'ringing' || saysDoorbell(model)) return heroText(model.title, locale)
  const motion = motionOf(model)
  // Without a detector, or before it has said anything, all that is known is that the camera answers.
  return motion === undefined || motion.level === null || motion.word === null ? t('v2.devicePage.container.online') : heroText(motion.word, locale)
}

function subtitleOf(state: CameraState, model: HeroModel, view: Pick<PageView, 'headlineSince'>, now: number, t: Translate): string {
  if (state === 'off') return t('v2.cameras.disabledHint')
  if (state === 'offline') return view.headlineSince === null ? '' : sinceText(view.headlineSince, now, t)
  const last = motionOf(model)?.since ?? null
  return last === null ? '' : t('v2.devicePage.camera.lastMotion', { age: sinceText({ at: last, kind: 'updated' }, now, t) })
}

function hintOf(state: CameraState, asleep: boolean, admin: boolean, t: Translate): string | null {
  // Only an administrator finds the switch on the camera's screen.
  if (state === 'off') return admin ? t('v2.devicePage.camera.switchOn') : null
  if (state === 'offline') return t('v2.devicePage.camera.liveBack')
  return asleep ? t('v2.devicePage.camera.wakes') : null
}

function valuesOf(state: CameraState, model: HeroModel, view: Pick<PageView, 'values'>, locale: HeroLocale): readonly ValueRow[] {
  // What a camera that is out of service last reported is not how it is now.
  if (state === 'off') return []
  const ring = model.facts.find((fact) => fact.id === 'event' && fact.icon === 'bell')
  return [
    ...(ring === undefined ? [] : [{ key: 'ring', label: { key: 'v2.devicePage.camera.doorbell' }, value: heroText(ring.text, locale), at: null }]),
    ...view.values
      .filter((row) => row.key !== MOTION_VALUE)
      .map((row) => (state === 'offline' && row.key === LINK_VALUE ? { ...row, value: null } : row)),
  ]
}

export function cameraView(model: HeroModel, view: Pick<PageView, 'headlineSince' | 'values' | 'tone' | 'lit'>, facts: CameraFacts, locale: HeroLocale, t: Translate): CameraView {
  const state = stateOf(model, facts)
  const lit = view.lit && (state === 'ringing' || state === 'motion')
  const { functionsOff } = facts
  return {
    state,
    title: titleOf(state, model, locale, t),
    subtitle: subtitleOf(state, model, view, facts.now, t),
    tone: lit ? view.tone : 'muted',
    lit,
    hint: hintOf(state, facts.asleep, facts.admin, t),
    functionsOff: state === 'off' || functionsOff === null || functionsOff === 0 ? null : t('v2.cameraSwitches.badgeLabel', { count: functionsOff }),
    mayRefresh: state !== 'off' && state !== 'offline',
    values: valuesOf(state, model, view, locale),
  }
}
