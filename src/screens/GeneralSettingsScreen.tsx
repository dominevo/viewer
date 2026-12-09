/**
 * The shell's General settings (`/general-settings`) — what every app shares, on ONE page:
 * the App content (theme, language, haptics, profiles, updates), then the Advanced content
 * (network, diagnostics, data) below it.
 *
 * Reached from the shell rail (tablet, desktop) or the avatar sheet (phone). The Viewer's own
 * Settings tab keeps only the viewer's settings.
 */
import React from 'react'
import { View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { ScreenHeader } from '../components/ScreenHeader.js'
import { KeyboardAwareScrollView } from '../components/ui/KeyboardInset.js'
import { useScreenActive } from '../hooks/use-screen-active.js'
import { useTheme } from '../theme/theme-provider.js'
import { SCREEN_GUTTER, SPACING } from '../theme/tokens.js'
import { notificationsSupported } from '../notifications/native-support.js'
import { DataSection, DiagnosticsSection } from './settings/AdvancedSegment.js'
import { AboutSection, GeneralSection, SettingsFooterNote } from './settings/AppSegment.js'
import { NetworkSection } from './settings/NetworkSection.js'
import { NotificationsSection } from './settings/NotificationsSection.js'
import { PersonalDeviceSection } from './settings/PersonalDeviceSection.js'
import { personalDeviceSupported } from '../personal-device/native.js'
import { SettingsGrid } from './settings/SettingsGrid.js'

export function GeneralSettingsScreen(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const screenActive = useScreenActive()

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScreenHeader title={t('v2.apps.generalSettings')} />
      <KeyboardAwareScrollView
        contentContainerStyle={{
          paddingHorizontal: SCREEN_GUTTER,
          paddingTop: SPACING.xl,
          paddingBottom: SPACING['3xl'],
          gap: SPACING['2xl'],
        }}
      >
        <SettingsGrid>
          <GeneralSection />
          {personalDeviceSupported() ? <PersonalDeviceSection /> : notificationsSupported() ? <NotificationsSection /> : null}
          <AboutSection />
          <NetworkSection active={screenActive} />
          <DiagnosticsSection />
          <DataSection />
        </SettingsGrid>
        <SettingsFooterNote />
      </KeyboardAwareScrollView>
    </View>
  )
}
