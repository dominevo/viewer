/**
 * What an opened notification can show first (planning#1715): which choices a rule can make, and why
 * the others are not possible. The admin UI's `opens-on-model.ts`, by the same names: no published
 * helper answers it. The hub judges each notification again when it sends it; this only says, while
 * the rule is written, what it could never honour.
 *
 * What the form cannot know is not called impossible: devices that have not been read yet, the camera
 * a sensor is linked to, a notifier whose kind is not described.
 */
import { ruleKindHasPictures, ruleKindSpec } from '@dominevo/types/client'

import type { NcOpensOn, NcTargetOverrides, Target, TargetKind } from '../../data/notification-center.js'
import { ruleFormKind, type NcRuleFormState } from './rule-editor.js'
import { projectRuleScope } from './rule-scope-model.js'

/** Why a choice is not possible; each has its sentence in the locales. */
export type OpensOnReason = 'liveNone' | 'clipOff' | 'clipNever' | 'debugRule' | 'debugNothing'

/** The choices that are not possible, each with its reason. */
export type OpensOnBlocks = Readonly<Partial<Record<NcOpensOn, OpensOnReason>>>

const CAMERA_TYPE = 'camera'

/** A device as far as this question reads it. */
export interface OpensOnDevice {
  readonly id: number
  readonly type: string
}

/** The devices this rule names, when it names them: the ones whose type decides `live`. */
export function opensOnDeviceIds(form: NcRuleFormState): readonly number[] {
  switch (ruleFormKind(form)) {
    // An alarm is filed under the camera that set it off, a mixed rule may hear one, the other system
    // events are judged by their kind, and the camera a sensor is linked to is not on this form.
    case 'alarm':
    case 'mixed':
    case 'system':
    case 'sensor':
      return []
    case 'device-events':
      return form.conditions.systemEvent?.deviceIds ?? []
    default:
      return projectRuleScope(form.deviceScope).include ?? []
  }
}

/**
 * The hub looks at the device of each notification, so a rule on several cameras can open live.
 * Blocked only when none of its notifications can be about a camera.
 */
function liveBlock(
  form: NcRuleFormState,
  devices: readonly OpensOnDevice[] | undefined,
): OpensOnReason | undefined {
  const kind = ruleFormKind(form)
  const about = form.conditions.systemEvent
  // An export is filed under its camera; the other system events have none.
  if (kind === 'system') return about?.kinds?.includes('export-completed') ? undefined : 'liveNone'
  if (kind === 'device-events' && about?.deviceTypes?.includes(CAMERA_TYPE) === false) return 'liveNone'
  const chosen = opensOnDeviceIds(form)
  if (chosen.length === 0) return undefined
  // A device missing from the answer (one this person may not see) is unknown, not "no camera".
  const typeOf = (id: number): string | undefined => devices?.find((device) => device.id === id)?.type
  return chosen.some((id) => (typeOf(id) ?? CAMERA_TYPE) === CAMERA_TYPE) ? undefined : 'liveNone'
}

function blocksOf(
  live: OpensOnReason | undefined,
  clip: OpensOnReason | undefined,
  debug: OpensOnReason | undefined,
): OpensOnBlocks {
  return {
    ...(live !== undefined ? { live } : {}),
    ...(clip !== undefined ? { clip } : {}),
    ...(debug !== undefined ? { debug } : {}),
  }
}

/** `devices` undefined = not read yet. `debugOn`: a destination of the rule has its debug tools on. */
export function eventRuleOpensOnBlocks(
  form: NcRuleFormState,
  devices: readonly OpensOnDevice[] | undefined,
  debugOn: boolean,
): OpensOnBlocks {
  const spec = ruleKindSpec(ruleFormKind(form))
  const sends = spec.carriesMedia
    ? form.media.clip === true || form.media.gif === true
    : spec.deliversSourceRulePictures === true
  const clip = sends ? undefined : spec.carriesMedia ? 'clipOff' : 'clipNever'
  const debug = !ruleKindHasPictures(spec) ? 'debugNothing' : debugOn ? undefined : 'debugRule'
  return blocksOf(liveBlock(form, devices), clip, debug)
}

/** A timelapse sends one notification per camera, with the video it made; it has no boxes. */
export const TIMELAPSE_OPENS_ON_BLOCKS: OpensOnBlocks = { debug: 'debugNothing' }

/** The app's own notifier declares this media type: only its opened view can start on the debug tools. */
const OPENED_VIEW_MEDIA = 'live-grant'

/** At least one destination of the rule has its debug tools on and an opened view to show them in. */
export function anyDebugTools(
  targetIds: readonly string[],
  overrides: NcTargetOverrides | undefined,
  targets: readonly Target[],
  kinds: readonly TargetKind[] | undefined,
): boolean {
  return targetIds.some((id) => {
    if (overrides?.[id]?.debugTools !== true) return false
    const target = targets.find((candidate) => candidate.id === id)
    const declared = kinds?.find((kind) => kind.kind === target?.kind && kind.addonId === target.addonId)
    const media: readonly string[] | undefined = declared?.caps.attachments.mediaTypes
    return media?.includes(OPENED_VIEW_MEDIA) ?? true
  })
}
