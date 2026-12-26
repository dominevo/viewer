/**
 * LaunchPreferenceSheet — "Open at launch": the app the viewer opens with, or
 * the last one used. Opened from the drawer's bottom block.
 */
import React from 'react'
import { useTranslation } from 'react-i18next'
import type { AppLabel } from '@dominevo/types'

import { RowsMenu } from '../components/ui/RowsMenu.js'
import { useAppCatalog } from '../data/use-apps.js'
import { Settings } from '../lib/icons.js'
import { useAppStore } from './app-store.js'
import { launchChoices } from './launch-choices.js'

export interface LaunchPreferenceSheetProps {
  readonly onClose: () => void
}

export function LaunchPreferenceSheet({ onClose }: LaunchPreferenceSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  const { catalog } = useAppCatalog()
  const preference = useAppStore((s) => s.launchPreference)
  const setPreference = useAppStore((s) => s.setLaunchPreference)
  const translate = (label: AppLabel): string => t(label.key, { defaultValue: label.fallback })
  return (
    <RowsMenu
      visible
      onClose={onClose}
      label={t('v2.apps.openAtLaunch')}
      anchor={null}
      testID="launch-preference"
      rows={launchChoices(catalog, translate).map((choice) => ({
        id: choice.preference,
        testID: `launch-option-${choice.preference}`,
        icon: Settings,
        label: choice.label ?? t('v2.apps.launchLast'),
        selected: choice.preference === preference,
        onPress: () => setPreference(choice.preference),
      }))}
    />
  )
}
