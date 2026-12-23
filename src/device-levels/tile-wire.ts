/**
 * What a design reads off the tile and what a control may carry that the installed `@dominevo/types` does not describe
 * yet (planning#1407): `showIf` / `selectedBind` / `enabledBind` / `valueBind` bind to a dotted path under `tile.`, and a
 * `buttons` or `stepper` control. Read at the boundary, from unknown data, so a hub that does not send any of it changes
 * nothing, and no field is trusted before it is checked.
 */
import { z } from 'zod'

import { log } from '../lib/logger.js'

const TILE_PREFIX = 'tile.'

/** The value a `tile.<path>` bind names, `undefined` when any step of the path is not there. */
export function tileValue(tile: object, bind: string): unknown {
  if (!bind.startsWith(TILE_PREFIX)) return undefined
  let current: unknown = tile
  for (const key of bind.slice(TILE_PREFIX.length).split('.')) {
    if (typeof current !== 'object' || current === null) return undefined
    current = Reflect.get(current, key)
  }
  return current
}

/** A flag bind is true only while the tile says `true`: a missing field, a null and a false all read as not true. */
export function tileFlag(tile: object, bind: string): boolean {
  return tileValue(tile, bind) === true
}

/** A word bind: the text the tile carries, `null` when it is missing, null or empty (drawn as a placeholder). */
export function tileText(tile: object, bind: string): string | null {
  const value = tileValue(tile, bind)
  return typeof value === 'string' && value !== '' ? value : null
}

const warned = new Set<string>()

/** One warning per distinct cause, so a list of rows redrawing does not repeat it. */
export function warnOnce(key: string, message: string, data: Readonly<Record<string, unknown>>): void {
  if (warned.has(key)) return
  warned.add(key)
  log.warn('device-levels', message, data)
}

/**
 * Every gate of a chain must be true: a box inside a hidden box is hidden with it. A `tile.` flag that is false or missing
 * hides; a bind the row cannot read at all (not under `tile.`) is not an answer, so the box stays drawn as it always was.
 */
export function gatesOpen(tile: object, gates: readonly string[]): boolean {
  return gates.every((gate) => {
    if (gate.startsWith(TILE_PREFIX)) return tileFlag(tile, gate)
    warnOnce(`gate:${gate}`, 'a showIf bind the row cannot read; the box stays drawn', { bind: gate })
    return true
  })
}

const OperandSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }),
  z.object({ kind: z.literal('number'), value: z.number() }),
  z.object({ kind: z.literal('text'), value: z.string() }),
  z.object({ kind: z.literal('step'), value: z.number() }),
])

const ButtonSchema = z.object({
  id: z.string(),
  icon: z.string().optional(),
  label: z.string().optional(),
  command: z.object({ action: z.string(), operand: OperandSchema.optional() }).optional(),
  selectedBind: z.string().optional(),
  enabledBind: z.string().optional(),
})

const ControlSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('buttons'), buttons: z.array(ButtonSchema) }),
  z.object({ kind: z.literal('stepper'), minus: ButtonSchema, plus: ButtonSchema, value: z.string(), valueBind: z.string().optional() }),
])

export type WireButton = z.infer<typeof ButtonSchema>
export type WireControl = z.infer<typeof ControlSchema>

/** A `buttons` or `stepper` control, `null` for any other kind (a slider is the installed types' own) or a malformed one. */
export function parseWireControl(control: unknown): WireControl | null {
  const parsed = ControlSchema.safeParse(control)
  return parsed.success ? parsed.data : null
}

/** Whether a control uses a field the installed contract does not have: only such a control is the oscillation's to draw. */
export function usesTileBinds(control: WireControl): boolean {
  if (control.kind === 'buttons') return control.buttons.some((b) => b.selectedBind !== undefined || b.enabledBind !== undefined)
  return control.valueBind !== undefined || control.minus.enabledBind !== undefined || control.plus.enabledBind !== undefined
}

/** The `control:<id>` action's id, `null` for any other action. */
export function controlIdOf(action: string): string | null {
  return action.startsWith('control:') ? action.slice('control:'.length) : null
}

/** What a command's operand sends: a number or text as it is, a step as its sign for the hub to resolve. `undefined` = none. */
export function operandValue(operand: z.infer<typeof OperandSchema> | undefined): number | string | undefined {
  if (operand === undefined || operand.kind === 'none') return undefined
  return operand.value
}
