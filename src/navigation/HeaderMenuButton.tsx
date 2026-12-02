/**
 * HeaderMenuButton — the ☰ at the right of an inner screen's header. It opens
 * the same shell sheet as the avatar in the home bar, and is not drawn where the
 * shell rail already carries the avatar.
 */
import React, { memo } from 'react'
import { useTranslation } from 'react-i18next'

import { useAppStore } from '../apps/app-store.js'
import { useShellRailShown } from '../apps/use-shell.js'
import { HEADER_BUTTON_SIZE } from '../components/screen-header-metrics.js'
import { GlassButton } from '../components/ui/GlassButton.js'
import { Menu } from '../lib/icons.js'

export const HEADER_MENU_TEST_ID = 'header-menu-button'

export const HeaderMenuButton = memo(function HeaderMenuButton(): React.JSX.Element | null {
  const { t } = useTranslation()
  const openShellSheet = useAppStore((s) => s.openShellSheet)
  const railShown = useShellRailShown()
  if (railShown) return null
  return (
    <GlassButton
      icon={Menu}
      label={t('v2.apps.openMenu')}
      onPress={() => openShellSheet('full')}
      size={HEADER_BUTTON_SIZE}
      testID={HEADER_MENU_TEST_ID}
    />
  )
})
