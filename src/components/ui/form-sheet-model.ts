/** `FormSheet`, pure: the fields, their errors, and whether Submit is allowed. */
import { KEEP_SECRET, type SecretChange } from './secret-field-model.js'

/**
 * `boolean` (host API 6) is a switch whose value in `values` is the string `'true'` or `'false'`
 * (absent = off); `select` (host API 6) picks one of `options` and stores its `value`; `note`
 * (host API 6) is read-only explanatory text (`text`), holds no value and is never an error.
 */
export type FormFieldKind = 'text' | 'multiline' | 'number' | 'secret' | 'boolean' | 'select' | 'note'

export interface FormFieldOption {
  readonly value: string
  readonly label: string
}

/** The string a `boolean` field stores. */
export function formBoolean(value: boolean): string {
  return value ? 'true' : 'false'
}

/** A `boolean` field's value as the switch reads it: only `'true'` is on. */
export function readFormBoolean(value: string | undefined): boolean {
  return value === 'true'
}

export interface FormFieldSpec {
  readonly id: string
  readonly label: string
  readonly kind?: FormFieldKind
  readonly required?: boolean
  readonly placeholder?: string
  readonly help?: string
  /** `select` only: the choices. */
  readonly options?: readonly FormFieldOption[]
  /** `note` only: the text drawn (`label` is not shown for a note). */
  readonly text?: string
  /** `secret` only: whether the hub already holds a value (the value itself is never known here). */
  readonly isSet?: boolean
  /** A message when the value is not acceptable, `null` when it is. Not run on an empty optional field. */
  readonly validate?: (value: string) => string | null
}

export type FieldError = { readonly kind: 'required' } | { readonly kind: 'message'; readonly message: string }

export interface FormDraft {
  readonly values: Readonly<Record<string, string>>
  readonly secrets: Readonly<Record<string, SecretChange>>
}

function validateField(field: FormFieldSpec, draft: FormDraft): FieldError | null {
  if (field.kind === 'secret') {
    const change = draft.secrets[field.id] ?? KEEP_SECRET
    // Required means "there will be a secret after Save": stored and kept, or newly typed.
    const present = change.kind === 'set' ? change.value.trim() !== '' : change.kind === 'keep' && field.isSet === true
    if (field.required === true && !present) return { kind: 'required' }
    return null
  }
  if (field.kind === 'note' || field.kind === 'boolean') return null
  const value = draft.values[field.id] ?? ''
  if (value.trim() === '') return field.required === true ? { kind: 'required' } : null
  const message = field.validate?.(value) ?? null
  return message === null ? null : { kind: 'message', message }
}

/** Client-side errors per field; a hub-side error (`serverErrors`, keyed by field id) wins over them. */
export function fieldErrors(
  fields: readonly FormFieldSpec[],
  draft: FormDraft,
  serverErrors: Readonly<Record<string, string>> = {},
): Readonly<Record<string, FieldError>> {
  const out: Record<string, FieldError> = {}
  for (const field of fields) {
    const server = serverErrors[field.id]
    const error: FieldError | null = server !== undefined ? { kind: 'message', message: server } : validateField(field, draft)
    if (error !== null) out[field.id] = error
  }
  return out
}

/** Submit is offered when nothing is invalid and no save is in flight. */
export function canSubmit(errors: Readonly<Record<string, FieldError>>, busy: boolean): boolean {
  return !busy && Object.keys(errors).length === 0
}
