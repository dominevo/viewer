/**
 * command-refusal — the reason in the ANSWER of a command the hub took and did not carry out (planning#1422), read in the
 * order the hub's own surfaces read it: its words, else its detail, else its reason code. A saved preset names each field
 * that did not land; it is said in this app's word for it, or not at all. `null` = nothing was refused.
 */
/** The app's words for a key of its catalogue. */
type Words = (key: string) => string

const read = (value: unknown, key: string): unknown => (typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined)
const textOf = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value : null)

const NOT_CARRIED_OUT: readonly unknown[] = ['refused', 'partial']

/** By the first part of the hub's path (`oscillationAxes.horizontal.angle`). */
const FIELD_KEYS = new Map([
  ['speed', 'v2.devicePage.fan.speed'],
  ['preset', 'v2.devicePage.fan.mode'],
  ['direction', 'v2.devicePage.fan.direction'],
  ['oscillationAxes', 'v2.devicePage.fan.oscillation'],
])

/** One line for each field that did not land, once. */
function fieldLines(fields: unknown, t: Words): readonly string[] {
  const lines = (Array.isArray(fields) ? fields : []).flatMap((field: unknown): readonly string[] => {
    if (read(field, 'outcome') === 'applied') return []
    const key = FIELD_KEYS.get(textOf(read(field, 'field'))?.split('.')[0] ?? '')
    const parts = [key === undefined ? null : t(key), textOf(read(field, 'message'))].filter((part) => part !== null)
    return parts.length === 0 ? [] : [parts.join(': ')]
  })
  return [...new Set(lines)]
}

export function refusalOf(answer: unknown, t: Words): string | null {
  if (read(answer, 'accepted') !== false && !NOT_CARRIED_OUT.includes(read(answer, 'status'))) return null
  const said = textOf(read(answer, 'message')) ?? textOf(read(answer, 'detail'))
  if (said !== null) return said
  const lines = fieldLines(read(answer, 'fields'), t)
  return lines.length > 0 ? lines.join('\n') : (textOf(read(answer, 'reason')) ?? t('v2.commandError.refused'))
}
