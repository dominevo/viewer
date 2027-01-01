/**
 * kit-settings-time-cell — a time of day on a settings form (a text field whose `pattern` admits only HH:MM): a row
 * with the value, and the clock the rules use. It writes the same HH:MM string into the draft; emptying it, when the
 * field is not required, writes the empty string a typed box would.
 */
import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { formatClock, minuteOfHhmm } from '../components/ui/date-time-picker-model.js'
import { Row } from '../components/ui/Row.js'
import type { CellProps } from './kit-settings-fields.js'
import { ClockSheet } from './kit-rule-times-sheet.js'
import type { SettingsField } from './settings-form-model.js'

export function TimeCell({ field, value, onChange, last }: CellProps & { readonly field: Extract<SettingsField, { kind: 'text' }> }): React.JSX.Element {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const stored = typeof value === 'string' ? value : ''
  const pick = (next: string): void => {
    setOpen(false)
    onChange(next)
  }
  return (
    <>
      <Row label={field.label} {...(field.description !== undefined ? { description: field.description } : {})} value={stored === '' ? t('v2.kitSettings.timeNone') : stored} onPress={() => setOpen(true)} last={last} />
      {open ? (
        <ClockSheet
          title={field.label}
          // Any minute can be typed in such a box on the web form, so any can be chosen here.
          step={1}
          minute={minuteOfHhmm(stored) ?? 0}
          onClose={() => setOpen(false)}
          onDone={(minute) => pick(formatClock(minute))}
          {...(field.required || stored === '' ? {} : { onClear: () => pick('') })}
        />
      ) : null}
    </>
  )
}
