/**
 * The Row's content: the design's binds read against the live tile and values. Pure, so a spec drives every state
 * (offline, no value, armed) without rendering. Words and numbers come from the hub; this only picks and joins.
 */
import { LEVEL_ACTION_ICONS, LEVEL_FALLBACK_ICON, type DeviceTile, type WidgetCommand, type WidgetControl } from '@dominevo/types/client'

import type { ActionEffect, ActionView, LevelRowData, ReadValueResult, RowView, StatePart, StepperView } from './row-types.js'
import type { ActionSpec, RowSpec } from './row-spec.js'

const SEPARATOR = ' · '
const SECONDARY_PREFIX = 'tile.secondary.'

function actionIcon(id: string): string {
  const icons: Readonly<Record<string, string>> = LEVEL_ACTION_ICONS
  return icons[id] ?? LEVEL_FALLBACK_ICON
}

/** A number as the hub's unit wants it: `60%`, `21.5°C`, `3.2 kWh`. */
export function numberText(value: number, unit: string, precision: number | null = null): string {
  const digits = precision === null ? String(Number(value.toFixed(1))) : value.toFixed(precision)
  if (unit === '') return digits
  return unit.startsWith('%') || unit.startsWith('°') ? `${digits}${unit}` : `${digits} ${unit}`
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
  if (bind === 'tile.stateText') return tile.stateText.text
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
    const text = stateText(data, part.bind, part.unit)
    if (text === null || text === '') continue
    if (out.some((p) => p.text.includes(text))) continue
    out.push({ text, priority: part.priority, kind: part.kind })
  }
  return out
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
  }
}

function buttonAction(spec: Extract<ActionSpec, { kind: 'button' }>, data: LevelRowData): ActionView | null {
  if (spec.bind === 'tile.primary') return primaryAction(data.tile, spec)
  if (!spec.bind.startsWith('commands.')) return null
  const key = spec.bind.slice('commands.'.length)
  const command = data.commands[key]
  return command === undefined ? null : commandAction(key, command, spec)
}

function clampStep(value: number, min: number, max: number, step: number): number {
  const stepped = Math.round((value - min) / step) * step + min
  return Math.min(max, Math.max(min, Number(stepped.toFixed(4))))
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
    text: numberText(value, control.unit),
    minusTo: value <= control.min ? null : clampStep(value - move, control.min, control.max, control.step),
    plusTo: value >= control.max ? null : clampStep(value + move, control.min, control.max, control.step),
    priority,
  }
}

/** The Row of one device: the parts a surface draws, from the parsed design and the live reads. */
export function resolveRow(spec: RowSpec, data: LevelRowData, name: string | null = null): RowView {
  const { tile } = data
  const actions: ActionView[] = []
  let stepper: StepperView | null = null
  for (const action of spec.actions) {
    if (action.kind === 'button') {
      const view = buttonAction(action, data)
      if (view !== null) actions.push(view)
      continue
    }
    const key = action.bind.startsWith('controls.') ? action.bind.slice('controls.'.length) : null
    const control = key === null ? undefined : data.controls[key]
    if (key !== null && control !== undefined && stepper === null) stepper = stepperOf(key, control, data, action.priority)
  }
  const value = spec.valueBind === null ? null : stateText(data, spec.valueBind, null)
  return {
    iconKey: tile.icon,
    tone: tile.tone,
    lit: tile.state === 'on',
    name: name ?? data.design.name,
    state: stateParts(spec, data),
    value,
    actions,
    stepper,
  }
}
