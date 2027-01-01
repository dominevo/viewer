/**
 * A stored secret of `SettingsSchemaForm` (D789): one box with an eye. The draft holds only what the person typed or the
 * instruction to remove. A revealed value lives in `useSecretReveal` while it is left alone, so a field only looked at
 * sends nothing. Once a person edits it, what is in the box is what they typed and is a draft like any other. Emptying a
 * box that showed a value removes it.
 */
import React from 'react'
import { Platform } from 'react-native'
import { useTranslation } from 'react-i18next'

import { SecretInput } from '../components/ui/SecretField.js'
import { Frame } from './kit-settings-frame.js'
import type { CellProps } from './kit-settings-fields.js'
import { SECRET_CLEAR, secretRef, secretState, type SecretState } from './settings-form-model.js'
import { useSecretReveal } from './use-secret-reveal.js'

const STATUS: Record<SecretState, 'set' | 'not-set' | 'will-replace' | 'will-clear'> = { set: 'set', 'not-set': 'not-set', 'will-change': 'will-replace', 'will-clear': 'will-clear' }

export function SecretCell({ field, value, original, onChange, last }: CellProps): React.JSX.Element {
  const { t } = useTranslation()
  const isStored = secretState(original, original) === 'set'
  const eye = useSecretReveal(secretRef(original))
  const state = secretState(original, value)
  const typed = state === 'will-change' && typeof value === 'string' ? value : null
  const text = state === 'will-clear' ? '' : (typed ?? eye.value ?? '')
  const onChangeText = (next: string): void => {
    eye.typed()
    // Emptying what can be seen removes it; a value typed back to the shown one is no change at all.
    if (next === '') onChange(isStored ? SECRET_CLEAR : original)
    else onChange(next === eye.value ? original : next)
  }
  const refusal = eye.refused === null ? undefined : t(eye.refused === 'forbidden' ? 'v2.kit.secret.revealForbidden' : 'v2.kit.secret.revealFailed')
  return (
    <Frame last={last}>
      <SecretInput
        inForm
        label={field.label}
        description={field.description}
        status={STATUS[state]}
        text={text}
        secure={!eye.shown}
        placeholder={isStored && state === 'set' ? '••••••••' : t('v2.kit.secret.placeholder')}
        autoComplete={Platform.OS === 'web' ? 'new-password' : 'off'}
        onChangeText={onChangeText}
        {...(eye.available && state !== 'will-clear' ? { eye: { shown: eye.shown, busy: eye.busy, onPress: () => eye.press(typed !== null) } } : {})}
        {...(isStored && state === 'set' && !eye.available ? { onClear: () => onChange(SECRET_CLEAR) } : {})}
        {...(state === 'will-change' || state === 'will-clear' ? { onUndo: () => onChange(original) } : {})}
        {...(refusal !== undefined ? { error: refusal } : {})}
      />
    </Frame>
  )
}
