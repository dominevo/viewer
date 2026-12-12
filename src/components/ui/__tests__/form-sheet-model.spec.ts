import { describe, expect, it } from 'vitest'
import { canSubmit, fieldErrors, type FormFieldSpec } from '../form-sheet-model.js'

const fields: FormFieldSpec[] = [
  { id: 'name', label: 'Name', required: true },
  { id: 'port', label: 'Port', kind: 'number', validate: (v) => (Number(v) > 0 ? null : 'Must be positive') },
  { id: 'token', label: 'Token', kind: 'secret', required: true, isSet: true },
]
const draft = (values: Record<string, string>, secrets = {}) => ({ values, secrets })

describe('fieldErrors', () => {
  it('flags a required field left empty, and nothing for an empty optional one', () => {
    const e = fieldErrors(fields, draft({ name: '  ' }))
    expect(e['name']).toEqual({ kind: 'required' })
    expect(e['port']).toBeUndefined()
  })

  it('runs the field validator on a non-empty value', () => {
    expect(fieldErrors(fields, draft({ name: 'a', port: '-1' }))['port']).toEqual({ kind: 'message', message: 'Must be positive' })
  })

  it('a required secret is satisfied by a stored one (kept) or a typed one, not by clearing it', () => {
    expect(fieldErrors(fields, draft({ name: 'a' }))['token']).toBeUndefined()
    expect(fieldErrors(fields, draft({ name: 'a' }, { token: { kind: 'clear' } }))['token']).toEqual({ kind: 'required' })
    const unset: FormFieldSpec[] = [{ id: 'token', label: 'Token', kind: 'secret', required: true, isSet: false }]
    expect(fieldErrors(unset, draft({}))['token']).toEqual({ kind: 'required' })
    expect(fieldErrors(unset, draft({}, { token: { kind: 'set', value: 'x' } }))['token']).toBeUndefined()
  })

  it('a hub error wins over the client check, per field', () => {
    const e = fieldErrors(fields, draft({ name: 'taken' }), { name: 'Already exists' })
    expect(e['name']).toEqual({ kind: 'message', message: 'Already exists' })
  })
})

describe('canSubmit', () => {
  it('needs no errors and no save in flight', () => {
    expect(canSubmit({}, false)).toBe(true)
    expect(canSubmit({}, true)).toBe(false)
    expect(canSubmit({ name: { kind: 'required' } }, false)).toBe(false)
  })
})
