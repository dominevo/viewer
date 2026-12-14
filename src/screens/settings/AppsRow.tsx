/**
 * Settings → App → General: "Apps" (planning#1238). The row opens the "Edit apps" sheet (order and visibility,
 * synced with the account). The apps the operator hid are listed under it so each can still be opened — the
 * sheet is where they are shown again. Absent until the hub's app list answered.
 */
import React from 'react'
import { useTranslation } from 'react-i18next'

import { AppIconView } from '../../apps/AppIconView.js'
import { useEditAppsStore } from '../../apps/edit-apps-store.js'
import { useShellActions, useShellApps } from '../../apps/use-shell.js'
import { Row } from '../../components/ui/Row.js'
import { hapticTap } from '../../lib/haptics.js'
import { LayoutGrid } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'

const HIDDEN_ICON_SIZE = 18

export function AppsRow(): React.JSX.Element | null {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const shell = useShellApps()
  const { goApp } = useShellActions()
  const openSheet = useEditAppsStore((s) => s.openSheet)
  if (shell.selectorState !== 'ready' || shell.allApps.length < 2) return null
  const hidden = shell.allApps.filter((app) => app.hidden)
  return (
    <>
      <Row
        testID="settings-apps-row"
        icon={LayoutGrid}
        label={t('v2.apps.editAppsRow')}
        description={hidden.length > 0 ? t('v2.apps.editAppsRowHidden', { count: hidden.length }) : t('v2.apps.editAppsRowOrder')}
        onPress={() => {
          hapticTap()
          openSheet()
        }}
      />
      {hidden.map((app) => (
        <Row
          key={app.id}
          testID={`settings-hidden-app-${app.id}`}
          leading={<AppIconView icon={app.icon} addonId={app.addonId} size={HIDDEN_ICON_SIZE} color={colors.foregroundMuted} />}
          label={app.label}
          description={t('v2.apps.hiddenApps')}
          onPress={() => goApp(app.id)}
        />
      ))}
    </>
  )
}
