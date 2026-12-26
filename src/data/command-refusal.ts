/**
 * command-refusal — the reason in the ANSWER of a command the hub took and did not carry out (planning#1422): a fan's
 * axis answers `refused` with one line, a saved preset names each field that did not land. `null` = nothing was refused.
 */
const read = (value: unknown, key: string): unknown => (typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined)

const NOT_CARRIED_OUT: readonly unknown[] = ['refused', 'partial']

export function refusalOf(answer: unknown): string | null {
  const status = read(answer, 'status')
  if (typeof status !== 'string' || !NOT_CARRIED_OUT.includes(status)) return null
  const detail = read(answer, 'detail')
  if (typeof detail === 'string' && detail !== '') return detail
  const fields = read(answer, 'fields')
  const lines = (Array.isArray(fields) ? fields : []).flatMap((field: unknown): readonly string[] => {
    if (read(field, 'outcome') === 'applied') return []
    const message = read(field, 'message')
    return [typeof message === 'string' && message !== '' ? `${String(read(field, 'field'))}: ${message}` : String(read(field, 'field'))]
  })
  return lines.length === 0 ? status : lines.join('\n')
}
