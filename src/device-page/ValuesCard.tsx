/** The other values of a device: a label and a value on each line. */
import React from 'react'
import { useTranslation } from 'react-i18next'

import { agoLabel } from '../personal-device/status.js'
import { PageCard, ValueLine } from './PageCard.js'
import type { ValueRow } from './page-model.js'

export function ValuesCard({ values, now }: { readonly values: readonly ValueRow[]; readonly now: number }): React.JSX.Element | null {
  const { t, i18n } = useTranslation()
  if (values.length === 0) return null
  return (
    <PageCard title={t('v2.devicePage.values')} testID="device-page-values">
      {values.map(({ key, label, value, at }) => (
        <ValueLine key={key} label={'text' in label ? label.text : t(label.key)} value={at === null ? value : agoLabel(at, now, i18n.language)} />
      ))}
    </PageCard>
  )
}
