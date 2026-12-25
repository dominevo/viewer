/**
 * The Row's content: the design's binds read against the live tile and values. Pure, so a spec drives every state
 * (offline, no value, armed) without rendering. Words and numbers come from the hub; this only picks and joins.
 */
import { LEVEL_ACTION_ICONS, LEVEL_FALLBACK_ICON, type DeviceTile, type WidgetCommand, type WidgetControl } from '@dominevo/types/client'

import { tileTone } from '../hero/device-tone.js'
import type { ActionEffect, ActionView, LevelRowData, ReadValueResult, RowView, StatePart, StepperView } from './row-types.js'
import type { ActionSpec, RowSpec } from './row-spec.js'
import { isUnread, partOfValue, saysValue } from './own-value.js'
import { numberText, stepTargets } from './row-steps.js'
import { unitControls, type UnitControls } from './row-units.js'
import {
  controlIdOf,
  gatesOpen,
  operandValue,
  parseWireControl,
  usesTileBinds,
  warnOnce,
  tileFlag,
  tileText,
  type WireButton,
  type WireControl,
} from './tile-wire.js'

const SECONDARY_PREFIX = 'tile.secondary.'
const STATE_TEXT_BIND = 'tile.stateText'
/** What a value the tile does not carry is drawn as. */
const PLACEHOLDER = '\u2014'

function actionIcon(id: string): string {
  const icons: Readonly<Record<string, string>> = LEVEL_ACTION_ICONS
  return icons[id] ?? LEVEL_FALLBACK_ICON
}

function readingText(reading: ReadValueResult | null | undefined): string | null {
  if (reading === null || reading === undefined || reading.value === null) return null
  if (typeof reading.value === 'number') {
    return numberText(reading.value, reading.display?.unit ?? '', reading.display?.precision ?? null)
  }
  return typeof reading.value === 'string' && reading.value !== '' ? reading.value : null
}

/** The number a `tile.secondary.<type>.value` bind names, `null` when the device reports none. */
function secondaryNumber(tile: DeviceTile, bind: string): number | null {
  if (!bind.startsWith(SECONDARY_PREFIX) || !bind.endsWith('.value')) return null
  const type = bind.slice(SECONDARY_PREFIX.length, -'.value'.length)
  const secondary = tile.secondary.find((s) => s.type === type)
  if (secondary === undefined || secondary.type === 'modes') return null
  return secondary.value
}

function stateText(data: LevelRowData, bind: string, unit: string | null): string | null {
  const { tile } = data
  if (bind === STATE_TEXT_BIND) return tile.stateText.text
  if (bind === 'tile.value') return tile.value?.text ?? null
  if (bind.startsWith(SECONDARY_PREFIX)) {
    const value = secondaryNumber(tile, bind)
    return value === null ? null : numberText(value, unit ?? '')
  }
  return readingText(data.values?.get(bind))
}

/** The state strip: the hub's parts in priority order of dropping, a part already said by an earlier one left out. */
function stateParts(spec: RowSpec, data: LevelRowData): readonly StatePart[] {
  const out: StatePart[] = []
  for (const part of spec.state) {
    if (!gatesOpen(data.tile, part.gates)) continue
    const text = stateText(data, part.bind, part.unit)
    if (text === null || text === '') continue
    if (out.some((p) => p.text.includes(text))) continue
    out.push({ text, priority: part.priority, kind: part.kind })
  }
  return out
}

interface Said {
  readonly value: string | null
  readonly state: readonly StatePart[]
}

/** The headline and the state strip as the design has them. */
function designSaid(spec: RowSpec, data: LevelRowData): Said {
  return { value: spec.valueBind === null ? null : stateText(data, spec.valueBind, null), state: stateParts(spec, data) }
}

/** The state and the one value this person chose, each said once ({@link LevelRowData.ownValue}). */
function ownSaid(spec: RowSpec, data: LevelRowData, key: string): Said {
  const part = partOfValue(key, spec.state)
  const drawn = part === undefined || !gatesOpen(data.tile, part.gates) ? null : stateText(data, part.bind, part.unit)
  const chosen = drawn ?? data.tile.value?.text ?? ''
  const state = data.tile.stateText.text
  const words = (text: string): readonly StatePart[] => (text === '' ? [] : [{ text, priority: 0, kind: 'text' }])
  if (chosen === '' || isUnread(chosen)) return { value: null, state: words(state) }
  const rest = isUnread(state) || saysValue(state, chosen) ? '' : state
  // A design with a value headline leads with the value; any other says the state first, and keeps the state's own
  // words when they are the value.
  if (spec.valueBind !== null) return { value: chosen, state: words(rest) }
  return { value: null, state: saysValue(state, chosen) ? words(state) : [...words(rest), ...words(chosen)] }
}

/** The control id a command key names: `primary.cover.open` -> `cover.open`, `row.<id>` -> `<id>`. */
function controlIdOfKey(key: string): string | null {
  for (const prefix of ['primary.', 'row.']) if (key.startsWith(prefix)) return key.slice(prefix.length)
  return null
}

function effectOf(key: string, command: WidgetCommand): ActionEffect {
  if (command.action.startsWith('control:')) return { kind: 'control', controlId: command.action.slice('control:'.length) }
  if (command.action === 'device.open') {
    // A confirmed control the design could not run on a widget: the Row arms it and runs the control the key names.
    const controlId = command.confirm === undefined ? null : controlIdOfKey(key)
    return controlId === null ? { kind: 'open' } : { kind: 'control', controlId }
  }
  return { kind: 'run', action: command.action }
}

function primaryAction(tile: DeviceTile, spec: Extract<ActionSpec, { kind: 'button' }>): ActionView | null {
  const primary = tile.primary
  if (primary === null) return null
  const opens = primary.needsInput || primary.local
  return {
    id: primary.id,
    iconKey: spec.iconKey ?? actionIcon(primary.id),
    label: primary.label.text,
    effect: opens ? { kind: 'open' } : { kind: 'run', action: primary.id },
    confirm: opens ? null : primary.confirm,
    priority: spec.priority,
    selected: false,
    disabled: false,
    group: null,
  }
}

function commandAction(key: string, command: WidgetCommand, spec: Extract<ActionSpec, { kind: 'button' }>): ActionView {
  return {
    id: key,
    iconKey: spec.iconKey ?? LEVEL_FALLBACK_ICON,
    label: spec.label ?? '',
    effect: effectOf(key, command),
    confirm: command.confirm ?? null,
    priority: spec.priority,
    selected: false,
    disabled: false,
    group: null,
  }
}

function buttonAction(spec: Extract<ActionSpec, { kind: 'button' }>, data: LevelRowData): ActionView | null {
  if (spec.bind === 'tile.primary') return primaryAction(data.tile, spec)
  if (!spec.bind.startsWith('commands.')) return null
  const key = spec.bind.slice('commands.'.length)
  const command = data.commands[key]
  return command === undefined ? null : commandAction(key, command, spec)
}

function stepperOf(id: string, control: WidgetControl, data: LevelRowData, priority: number): StepperView | null {
  if (control.kind !== 'slider') return null
  const value = control.valueBind === undefined ? null : secondaryNumber(data.tile, control.valueBind)
  // No reported value: no stepper at all (the other buttons share the line), never an inert one with a placeholder.
  if (value === null) return null
  const move = control.buttonStep ?? control.step
  return {
    id,
    action: control.command.action,
    controlId: null,
    text: numberText(value, control.unit),
    ...stepTargets({ value, min: control.min, max: control.max, step: control.step, move }),
    priority,
  }
}

/** What a button of a hub control does: its own `control:<id>` with its own operand, none when it has no command. */
function wireButtonAction(button: WireButton, group: string, tile: DeviceTile, priority: number): ActionView {
  const controlId = button.command === undefined ? null : controlIdOf(button.command.action)
  return {
    id: button.id,
    iconKey: button.icon ?? LEVEL_FALLBACK_ICON,
    label: button.label ?? '',
    effect:
      controlId === null || button.command === undefined
        ? { kind: 'open' }
        : { kind: 'control', controlId, ...valueOf(operandValue(button.command.operand)) },
    confirm: null,
    priority,
    selected: button.selectedBind !== undefined && tileFlag(tile, button.selectedBind),
    disabled: controlId === null || (button.enabledBind !== undefined && !tileFlag(tile, button.enabledBind)),
    group,
  }
}

function valueOf(value: number | string | undefined): { readonly value?: number | string } {
  return value === undefined ? {} : { value }
}

/** A stepper of intents: both steps run the same control, a step that is not enabled has no target. */
function wireStepper(
  id: string,
  control: Extract<WireControl, { kind: 'stepper' }>,
  tile: DeviceTile,
  priority: number,
): StepperView | null {
  const minus = wireButtonAction(control.minus, id, tile, priority)
  const plus = wireButtonAction(control.plus, id, tile, priority)
  if (minus.effect.kind !== 'control' || plus.effect.kind !== 'control') {
    warnOnce(`stepper:${id}:command`, 'a stepper control is not drawn: a step has no control command', { control: id })
    return null
  }
  if (minus.effect.controlId !== plus.effect.controlId) {
    warnOnce(`stepper:${id}:split`, 'a stepper control is not drawn: minus and plus name different controls', { control: id })
    return null
  }
  const text = control.valueBind === undefined ? control.value : (tileText(tile, control.valueBind) ?? PLACEHOLDER)
  return {
    id,
    action: minus.effect.controlId,
    controlId: minus.effect.controlId,
    text,
    minusTo: minus.disabled ? null : typeof minus.effect.value === 'number' ? minus.effect.value : null,
    plusTo: plus.disabled ? null : typeof plus.effect.value === 'number' ? plus.effect.value : null,
    priority,
  }
}

/** The buttons and the stepper the design itself names, in its order. */
function designControls(spec: RowSpec, data: LevelRowData): UnitControls {
  const { tile } = data
  const actions: ActionView[] = []
  let stepper: StepperView | null = null
  for (const action of spec.actions) {
    if (!gatesOpen(tile, action.gates)) continue
    if (action.kind === 'button') {
      const view = buttonAction(action, data)
      if (view !== null) actions.push(view)
      continue
    }
    const key = action.bind.startsWith('controls.') ? action.bind.slice('controls.'.length) : null
    const control = key === null ? undefined : data.controls[key]
    if (key === null || control === undefined) continue
    const wire = parseWireControl(control)
    if (wire === null && (control.kind === 'buttons' || control.kind === 'stepper')) {
      warnOnce(`control:${key}`, 'a control of the hub is not drawn: it does not read as a buttons or stepper control', { control: key })
    }
    // A buttons or stepper control with none of the fields this contract added is not the Row's: it draws as it always did.
    if (wire !== null && !usesTileBinds(wire)) continue
    if (wire?.kind === 'buttons') {
      actions.push(...wire.buttons.map((button) => wireButtonAction(button, key, tile, action.priority)))
    } else if (wire?.kind === 'stepper') {
      if (stepper === null) stepper = wireStepper(key, wire, tile, action.priority)
    } else if (stepper === null) {
      stepper = stepperOf(key, control, data, action.priority)
    }
  }
  return { actions, stepper }
}

/**
 * The Row of one device: the parts a surface draws, from the parsed design and the live reads. `remoteLabel` names the
 * remote button of a media player, `null` where this person may not open one.
 */
export function resolveRow(spec: RowSpec, data: LevelRowData, name: string | null = null, remoteLabel: string | null = null): RowView {
  const { tile } = data
  const design = designControls(spec, data)
  const units = unitControls(tile, design, remoteLabel)
  // With no known state the row says so and nothing else: a last level or a headline beside it would read as a state.
  const unknown = units !== null && tile.state === 'unknown'
  const said = unknown
    ? { value: null, state: stateParts({ ...spec, state: spec.state.filter((part) => part.bind === STATE_TEXT_BIND) }, data) }
    : data.ownValue === undefined
      ? designSaid(spec, data)
      : ownSaid(spec, data, data.ownValue)
  const { actions, stepper } = units ?? design
  return {
    iconKey: tile.icon,
    tone: tileTone(tile),
    // The hub's own word: an open cover or a heating thermostat is lit too. An older hub does not send it.
    lit: tile.lit ?? tile.state === 'on',
    name: name ?? data.design.name,
    state: said.state,
    value: said.value,
    actions,
    stepper,
    fromUnits: units !== null,
  }
}
