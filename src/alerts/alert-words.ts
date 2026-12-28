/** alert-words — the one line under a rule, and under a camera, on the Alerts pages. Pure: `t` is given. */
import { ruleKindOf } from '@dominevo/types/client'

import { onlyWhileArmed } from '../components/notifications/armed-state-rule.js'
import { resolveAudioLabelText, resolveEventLabelText } from '../data/event-label-vocabulary.js'
import type { NcViewerRule } from '../data/notification-center.js'
import type { RuleCameras } from './alerts-model.js'

export type AlertT = (key: string, params?: Readonly<Record<string, string | number>>) => string

type RuleSubject = Pick<NcViewerRule, 'delivery' | 'conditions'>

const SEPARATOR = ' · '
const PACKAGE = 'package'

/** A number stays on the line of what it counts: the text wraps at the separators instead. */
const unbroken = (text: string): string => text.replaceAll(' ', '\u00a0')

export const destinationWords = (count: number, t: AlertT): string => unbroken(t('v2.alerts.destinations', { count }))
export const cameraCountWords = (count: number, t: AlertT): string => unbroken(t('v2.alerts.cameras', { count }))

const unique = (values: readonly string[]): readonly string[] => [...new Set(values)]

/** "Person", "Crying", "Doorbell": what the rule waits for. Empty when only its name says it (a known face, a plate). */
export function subjectWords(rule: RuleSubject, t: AlertT): readonly string[] {
  const { conditions, delivery } = rule
  const named = conditions.identities ?? conditions.plates ?? conditions.labelEquals
  if (named !== undefined) return []
  switch (ruleKindOf(rule)) {
    case 'detection': {
      if (delivery === 'package-event') return [resolveEventLabelText(PACKAGE, t)]
      return unique((conditions.classes ?? []).map((id) => resolveEventLabelText(id, t)))
    }
    case 'sound':
      return unique((conditions.audio?.labels ?? []).map((label) => resolveAudioLabelText(label, t)))
    case 'sensor':
      return unique((conditions.sensorKinds ?? []).map((id) => resolveEventLabelText(id, t)))
    default:
      return []
  }
}

/** "Person, animal, parcel": the first word keeps its capital, the rest read as a list. */
function asList(words: readonly string[]): string {
  return words.map((word, i) => (i === 0 ? word : word.toLowerCase())).join(', ')
}

/**
 * Under a camera in the list: what it alerts for, how many of its rules are off, and that nothing of it is
 * sent to this person when that is known of each one (`notSent`).
 */
export function cameraLine(rules: readonly NcViewerRule[], t: AlertT, notSent: (rule: NcViewerRule) => boolean): string {
  const on = rules.filter((rule) => rule.enabled)
  const off = rules.length - on.length
  const unsent = (on.length > 0 ? on : rules).every(notSent) ? [unbroken(t('v2.alerts.notSent'))] : []
  if (on.length === 0) return [t('v2.alerts.allOff'), ...unsent].join(SEPARATOR)
  const words = unique(on.flatMap((rule) => (subjectWords(rule, t).length > 0 ? subjectWords(rule, t) : [rule.name])))
  return [asList(words), ...(off > 0 ? [unbroken(t('v2.alerts.off', { count: off }))] : []), ...unsent].join(SEPARATOR)
}

export interface RuleLineInput {
  readonly rule: NcViewerRule
  readonly t: AlertT
  /** The cameras it covers, when the line must say so (its switch acts on all of them). */
  readonly cameras?: RuleCameras | null
  /** The names of the zones that are known, by id; an id that is not here is still counted. */
  readonly zoneNames?: ReadonlyMap<string, string>
  /** It is known that nothing of it is sent to this person (`isNotSentToMe`). */
  readonly notSent: boolean
  /** Said in words where no switch shows it. */
  readonly sayOff?: boolean
}

/** Under a rule: "Person · zone Door · 2 destinations". */
export function ruleLine({ rule, t, cameras, zoneNames, notSent, sayOff = false }: RuleLineInput): string {
  const words = subjectWords(rule, t)
  return [
    ...(sayOff && !rule.enabled ? [t('v2.alerts.ruleOff')] : []),
    ...(words.length > 0 ? [asList(words)] : []),
    ...zoneWords(rule.conditions.zones?.ids ?? [], zoneNames, t),
    ...cameraWords(cameras, t),
    ...(onlyWhileArmed(rule.conditions) ? [t('v2.alerts.onlyArmed')] : []),
    ...(rule.targets.length > 0 ? [destinationWords(rule.targets.length, t)] : []),
    ...(notSent ? [unbroken(t('v2.alerts.notSent'))] : []),
  ].join(SEPARATOR)
}

/** What a rule of the alarm watches, inside a sentence: "person, 2 cameras". Its name when nothing else says it. */
export function watchedWords(rule: RuleSubject & Pick<NcViewerRule, 'name'>, cameras: RuleCameras | null, t: AlertT): string {
  const words = [...subjectWords(rule, t), ...cameraWords(cameras, t)].map((word) => word.toLowerCase())
  return words.length > 0 ? words.join(', ') : rule.name
}

function zoneWords(ids: readonly string[], names: ReadonlyMap<string, string> | undefined, t: AlertT): readonly string[] {
  if (ids.length === 0) return []
  const name = ids.length === 1 ? names?.get(ids[0] ?? '') : undefined
  return [name === undefined ? unbroken(t('v2.alerts.zones', { count: ids.length })) : t('v2.alerts.zone', { name })]
}

function cameraWords(cameras: RuleCameras | null | undefined, t: AlertT): readonly string[] {
  if (cameras === null || cameras === undefined) return []
  if (cameras.every) return [t('v2.alerts.everyCamera')]
  if (cameras.total === undefined) return [t('v2.alerts.everyCameraExcept', { count: cameras.except })]
  return cameras.total > 1 ? [cameraCountWords(cameras.total, t)] : []
}
