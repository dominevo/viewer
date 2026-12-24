/**
 * The controls a row takes from the tile's own units (`tile.rowActions`) instead of the design's primary and stepper.
 *
 * Two cases. A device whose state is not known has no primary, and the hub puts its directions in the units
 * (planning#1540): the row draws those commands and nothing else, none selected. And a media player (planning#1539),
 * whose volume and remote are always in the row, in every state and whatever order the units come in: the design carries no mute, and the
 * remote is a flag of the tile (`tile.remote`), opened here in place and never sent to the hub.
 */
import type { DeviceTile } from '@dominevo/types/client'

import { numberText, stepTargets } from './row-steps.js'
import type { ActionEffect, ActionView, StepperView } from './row-types.js'

type RowUnit = NonNullable<DeviceTile['rowActions']>[number]
type RowPart = RowUnit['parts'][number]
type RowAction = Extract<RowPart, { type: 'action' }>
type RowToggle = Extract<RowPart, { type: 'toggle' }>
type RowStepper = Extract<RowPart, { type: 'stepper' }>

export const REMOTE_ACTION_ID = 'remote'
const MUTE_CONTROL = 'volume.mute'
const VOLUME_ACTION = 'setLevel'
/** A tap moves the volume by the hub's step from wherever it is (35 to 45), on whole percents. */
const VOLUME_GRID = 1
/** A control that is always in the row; any other drops by its unit's place, whole units at a time. */
const KEPT = 0

/** The kinds a person commands. A cover is not here: its three buttons are always in the design. */
const COMMANDED_KINDS: ReadonlySet<DeviceTile['kind']> = new Set<DeviceTile['kind']>([
  'light',
  'switch',
  'fan',
  'heater',
  'siren',
  'lock',
  'valve',
  'climate',
  'alarm',
  'action',
  'vacuum',
  'mower',
  'media',
  'humidifier',
  'water-heater',
  'appliance',
  'pet-feeder',
  'pet-fountain',
  'group',
])

export interface UnitControls {
  readonly actions: readonly ActionView[]
  readonly stepper: StepperView | null
}

function effectOf(action: Omit<RowAction, 'type'>): ActionEffect {
  if (action.needsInput) return { kind: 'open' }
  const { command } = action
  if (command.via === 'run') return { kind: 'run', action: command.action }
  return { kind: 'control', controlId: command.control, ...(command.operand === undefined ? {} : { value: command.operand }) }
}

function actionView(action: Omit<RowAction, 'type'>, priority: number, selected = false): ActionView {
  return {
    id: action.command.via === 'run' ? action.command.action : action.command.control,
    iconKey: action.icon,
    label: action.label.text,
    effect: effectOf(action),
    confirm: action.needsInput ? null : action.confirm,
    priority,
    selected,
    disabled: false,
    group: null,
  }
}

/** A switch as one button: what a tap does now. A state that is not reported offers "on" and is never selected. */
function toggleView(toggle: RowToggle, priority: number): ActionView {
  return actionView(toggle.on === true ? toggle.turnOff : toggle.turnOn, priority, toggle.on === true)
}

/** The hub's stepper; none when no value is reported (never an inert one with a made-up number). */
function stepperView(unitId: string, stepper: RowStepper): StepperView | null {
  if (stepper.value === null) return null
  const run = stepper.command.via === 'run'
  const target = stepper.command.via === 'run' ? stepper.command.action : stepper.command.control
  return {
    id: unitId,
    action: target,
    controlId: run ? null : target,
    text: numberText(stepper.value, stepper.unit ?? ''),
    ...stepTargets({ value: stepper.value, min: stepper.min, max: stepper.max, step: VOLUME_GRID, move: stepper.step }),
    priority: KEPT,
  }
}

function isRunAction(part: RowPart): part is RowAction {
  return part.type === 'action' && part.command.via === 'run'
}

/** The state gives the device no direction: it is not known, or a lock is jammed. */
function hasNoDirection(tile: DeviceTile): boolean {
  if (!COMMANDED_KINDS.has(tile.kind)) return false
  return (tile.state === 'unknown' && tile.primary === null) || (tile.kind === 'lock' && tile.state === 'jammed')
}

/**
 * The tile actions the hub offers a device with no direction, `[]` for any other device and for a hub that sends none.
 * A jammed lock counts only with a lock or an unlock among them: a retry alone is no command over the lock.
 */
function directionCommands(tile: DeviceTile): readonly ActionView[] {
  if (!hasNoDirection(tile)) return []
  const parts = (tile.rowActions ?? []).flatMap((unit) => unit.parts).filter(isRunAction)
  const commands = parts.map((part) => actionView(part, KEPT))
  if (tile.state === 'jammed' && !commands.some((c) => c.id === 'lock' || c.id === 'unlock')) return []
  return commands
}

/** The Row would have no command at all for a device a person commands: the caller's present row keeps them. */
export function losesCommands(tile: DeviceTile): boolean {
  return hasNoDirection(tile) && tile.primary === null && directionCommands(tile).length === 0
}

function remoteView(tile: DeviceTile, label: string | null): readonly ActionView[] {
  if (tile.kind !== 'media' || tile.remote !== true || label === null) return []
  return [
    {
      id: REMOTE_ACTION_ID,
      iconKey: REMOTE_ACTION_ID,
      label,
      effect: { kind: 'remote' },
      confirm: null,
      priority: KEPT,
      selected: false,
      disabled: false,
      group: null,
    },
  ]
}

function isMute(part: RowPart): boolean {
  const command = part.type === 'action' ? part.command : part.type === 'toggle' ? part.turnOn.command : null
  return command?.via === 'control' && command.control === MUTE_CONTROL
}

function isVolumeStepper(part: RowPart): part is RowStepper {
  return part.type === 'stepper' && part.command.via === 'run' && part.command.action === VOLUME_ACTION
}

function partViews(part: RowPart, priority: number): readonly ActionView[] {
  if (part.type === 'action') return [actionView(part, priority)]
  return part.type === 'toggle' ? [toggleView(part, priority)] : []
}

/**
 * A player's volume and mute, always kept. They are found by what they run, so it makes no difference where the hub
 * puts them or whether it marks them `keep`.
 */
function volumeControls(units: readonly RowUnit[]): UnitControls {
  const parts = units.flatMap((unit) => unit.parts)
  const volume = parts.find(isVolumeStepper)
  return {
    stepper: volume === undefined ? null : stepperView(VOLUME_ACTION, volume),
    actions: parts.filter(isMute).flatMap((part) => partViews(part, KEPT)),
  }
}

/**
 * A player with no known state: its volume, mute and remote as in any other state, then play and pause as one unit,
 * dropped together where there is no room. With no volume and no mute from the hub the pair is always there.
 */
function unknownMediaControls(units: readonly RowUnit[], remote: readonly ActionView[], pair: readonly ActionView[]): UnitControls {
  const { stepper, actions } = volumeControls(units)
  const priority = stepper === null && actions.length === 0 ? KEPT : KEPT + 1
  return { stepper, actions: [...actions, ...remote, ...pair.map((action) => ({ ...action, priority }))] }
}

/** A player's controls: volume and mute, then the remote, all kept; then the other units in the hub's order. */
function mediaUnitControls(units: readonly RowUnit[], remote: readonly ActionView[]): UnitControls {
  const { stepper, actions } = volumeControls(units)
  const rest = units.flatMap((unit, at) =>
    unit.parts.filter((part) => !isMute(part)).flatMap((part) => partViews(part, unit.keep === true ? KEPT : at + 1)),
  )
  return { stepper, actions: [...actions, ...remote, ...rest] }
}

/**
 * The controls of a row that draws the hub's units, `null` for every other row (it draws `design`, unchanged).
 * `remoteLabel` is `null` where this person may not open a remote.
 */
export function unitControls(tile: DeviceTile, design: UnitControls, remoteLabel: string | null): UnitControls | null {
  const remote = remoteView(tile, remoteLabel)
  const commands = directionCommands(tile)
  if (commands.length > 0) {
    return tile.kind === 'media' ? unknownMediaControls(tile.rowActions ?? [], remote, commands) : { stepper: null, actions: commands }
  }
  // A cover's three commands are the design's own; with no known state its position goes, like any other reading.
  if (tile.kind === 'cover' && tile.state === 'unknown') return { actions: design.actions, stepper: null }
  if (tile.kind !== 'media') return null
  if (tile.rowActions !== undefined) return mediaUnitControls(tile.rowActions, remote)
  // A hub that sends no units (or an offline player): what its design draws, the remote and the volume kept.
  return {
    stepper: design.stepper === null ? null : { ...design.stepper, priority: KEPT },
    actions: [...remote, ...design.actions.map((action, at) => ({ ...action, priority: at + 1 }))],
  }
}
