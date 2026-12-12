/** `FormSheet`, pure: the fields, their errors, and whether Submit is allowed. */
import { KEEP_SECRET, type SecretChange } from './secret-field-model.js'

export type FormFieldKind = 'text' | 'multiline' | 'number' | 'secret'

export interface FormFieldSpec {
  readonly id: string
  readonly label: string
  readonly kind?: FormFieldKind
  readonly required?: boolean
  readonly placeholder?: string
  readonly help?: string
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
