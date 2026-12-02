/**
 * Settings tab — the VIEWER's own settings only (`settings/ViewingSegment.tsx`): stream
 * defaults, the timeline under it, the highlight and the camera list. What every app shares
 * (theme, language, updates, network, diagnostics, data) is the shell's General settings
 * (`GeneralSettingsScreen`), reached from the rail or the avatar sheet.
 */
import React from 'react'
import { View } from 'react-native'

import { KeyboardAwareScrollView } from '../components/ui/KeyboardInset.js'
import { useTabScrollPadding } from '../navigation/bottom-nav-inset.js'
import { useTheme } from '../theme/theme-provider.js'
import { SCREEN_GUTTER, SPACING } from '../theme/tokens.js'
import { ViewingSegment } from './settings/ViewingSegment.js'

export function SettingsScreen() {
  const { colors } = useTheme()
  const bottomPadding = useTabScrollPadding(SPACING['3xl'])
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }} testID="settings-viewer">
      <KeyboardAwareScrollView
        contentContainerStyle={{
          paddingHorizontal: SCREEN_GUTTER,
          paddingTop: SPACING.xl,
          paddingBottom: bottomPadding,
          gap: SPACING['2xl'],
        }}
      >
        <ViewingSegment />
      </KeyboardAwareScrollView>
    </View>
  )
}
