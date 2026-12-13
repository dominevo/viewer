import { describe, expect, it } from 'vitest'
import { canSubmit, fieldErrors, formBoolean, readFormBoolean, type FormFieldSpec } from '../form-sheet-model.js'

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

describe('host API 6 field kinds', () => {
  const kinds: FormFieldSpec[] = [
    { id: 'info', label: 'Info', kind: 'note', text: 'Saved to the hub', required: true },
    { id: 'on', label: 'On', kind: 'boolean', required: true },
    { id: 'mode', label: 'Mode', kind: 'select', required: true, options: [{ value: 'a', label: 'A' }] },
  ]
  it('a note and a boolean are never an error; a required select with nothing chosen is', () => {
    expect(fieldErrors(kinds, draft({}))).toEqual({ mode: { kind: 'required' } })
    expect(fieldErrors(kinds, draft({ mode: 'a' }))).toEqual({})
  })
  it('a boolean stores the strings true / false and only true reads as on', () => {
    expect(formBoolean(true)).toBe('true')
    expect(formBoolean(false)).toBe('false')
    expect(readFormBoolean('true')).toBe(true)
    expect(readFormBoolean('false')).toBe(false)
    expect(readFormBoolean(undefined)).toBe(false)
  })
})
