/**
 * Settings → General → "Open at launch": the app the viewer opens with, or the last one used. It was a row of the
 * avatar menu; the menu now holds General settings alone (planning#1118), so the row lives with the other
 * device-wide choices.
 */
import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AppLabel } from '@dominevo/types'

import { LaunchPreferenceSheet } from '../../apps/LaunchPreferenceSheet.js'
import { useAppStore } from '../../apps/app-store.js'
import { launchValueLabel } from '../../apps/launch-choices.js'
import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { useAppCatalog } from '../../data/use-apps.js'
import { Play } from '../../lib/icons.js'

export function LaunchPreferenceRow(): React.JSX.Element {
  const { t } = useTranslation()
  const { catalog } = useAppCatalog()
  const preference = useAppStore((s) => s.launchPreference)
  const [open, setOpen] = useState(false)
  const translate = (label: AppLabel): string => t(label.key, { defaultValue: label.fallback })
  const value = launchValueLabel(preference, catalog, translate) ?? t('v2.apps.launchLast')
  return (
    <>
      <Section>
        <Row icon={Play} label={t('v2.apps.openAtLaunch')} value={value} onPress={() => setOpen(true)} last testID="settings-open-at-launch" />
      </Section>
      {open ? <LaunchPreferenceSheet onClose={() => setOpen(false)} /> : null}
    </>
  )
}
