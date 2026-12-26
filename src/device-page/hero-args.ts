/**
 * The arguments of a value control's call: the model's own arguments plus the chosen value, put where the control says
 * (`valueArg` may be a dotted path into a nested argument). The model's arguments are never touched.
 */
import type { HeroCall, HeroControl } from '@dominevo/types'

export type ValueControl = Extract<HeroControl, { readonly valueArg: string }>
type Args = HeroCall['args']

function isArgs(value: Args[string] | undefined): value is Args {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function put(args: Args, path: readonly string[], value: string | number): Args {
  const [head, ...rest] = path
  if (head === undefined) return args
  if (rest.length === 0) return { ...args, [head]: value }
  const inner = args[head]
  return { ...args, [head]: put(isArgs(inner) ? inner : {}, rest, value) }
}

/** A white is shown and chosen in kelvin; the command takes it in mired. */
const MIRED_ARG = 'color.colorTemperature'

export function callWithValue(control: Pick<ValueControl, 'call' | 'valueArg'>, value: string | number): HeroCall {
  const sent = control.valueArg === MIRED_ARG && typeof value === 'number' ? Math.round(1_000_000 / value) : value
  return { ...control.call, args: put(control.call.args, control.valueArg.split('.'), sent) }
}
