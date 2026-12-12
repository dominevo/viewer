/**
 * A secret in a form, pure. The stored value never reaches the client: the hub says only WHETHER
 * one is set. The form therefore holds a CHANGE, never a value: keep what is stored, set a
 * new one, or clear it. Nothing here (or in `SecretField`) can display the stored secret.
 */
export type SecretChange =
  | { readonly kind: 'keep' }
  | { readonly kind: 'set'; readonly value: string }
  | { readonly kind: 'clear' }

export const KEEP_SECRET: SecretChange = { kind: 'keep' }

export type SecretStatus = 'set' | 'not-set' | 'will-replace' | 'will-clear'

export function secretStatus(isSet: boolean, change: SecretChange): SecretStatus {
  if (change.kind === 'set') return 'will-replace'
  if (change.kind === 'clear') return 'will-clear'
  return isSet ? 'set' : 'not-set'
}

/** What the input shows: only what was typed in this session. Always empty for `keep`/`clear`. */
export function secretInputText(change: SecretChange): string {
  return change.kind === 'set' ? change.value : ''
}

/** Typing: text is a new value; erasing it all goes back to "keep what is stored". */
export function typedSecret(text: string): SecretChange {
  return text === '' ? KEEP_SECRET : { kind: 'set', value: text }
}

export function canClearSecret(isSet: boolean, change: SecretChange): boolean {
  return isSet && change.kind !== 'clear'
}

/** The wire value of the change: `undefined` = leave alone, a string = replace, `null` = remove. */
export function secretPayload(change: SecretChange): string | null | undefined {
  if (change.kind === 'set') return change.value
  return change.kind === 'clear' ? null : undefined
}
