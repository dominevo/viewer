/**
 * The shell's General settings (`/general-settings`) — what every app shares, in two segments
 * (`settings/settings-segments.ts`): App (theme, language, haptics, profiles, updates) and
 * Advanced (network, diagnostics, data). The selector is the Library tab's `ScopeBar`.
 *
 * Reached from the shell rail (tablet, desktop) or the avatar sheet (phone). The Viewer's own
 * Settings tab keeps only the viewer's settings.
 *
 * Each segment is its OWN scroll view and stays mounted once visited (hidden, not unmounted), so
 * switching back lands where the operator left it. A segment never visited is never mounted —
 * Advanced's network poll costs nothing to an operator who only opens App.
 */
import React, { useState } from 'react'
import { View } from 'react-native'
import { router } from 'expo-router'
import { useTranslation } from 'react-i18next'

import { ScreenHeader } from '../components/ScreenHeader.js'
import { KeyboardAwareScrollView } from '../components/ui/KeyboardInset.js'
import { ScopeBar } from '../components/ui/ScopeBar.js'
import { useScreenActive } from '../hooks/use-screen-active.js'
import { useDeviceSettingsStore } from '../store/device-settings-store.js'
import { useTheme } from '../theme/theme-provider.js'
import { SCREEN_GUTTER, SPACING } from '../theme/tokens.js'
import { AdvancedSegment } from './settings/AdvancedSegment.js'
import { AppSegment } from './settings/AppSegment.js'
import { SETTINGS_SEGMENT_ORDER, buildSettingsSegments, type SettingsSegmentKey } from './settings/settings-segments.js'

export function GeneralSettingsScreen(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const screenActive = useScreenActive()
  const segment = useDeviceSettingsStore((s) => s.settings.settingsSegment)
  const setSegment = useDeviceSettingsStore((s) => s.setSettingsSegment)

  // Segments mounted so far. Grown DURING render (React's "adjust state while
  // rendering" pattern) so the newly selected segment is in the very first
  // commit that shows it — an effect would paint one empty frame first.
  const [visited, setVisited] = useState<ReadonlySet<SettingsSegmentKey>>(() => new Set([segment]))
  if (!visited.has(segment)) setVisited(new Set([...visited, segment]))

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScreenHeader title={t('v2.apps.generalSettings')} onBack={() => router.back()} bordered />
      <ScopeBar options={buildSettingsSegments(t)} value={segment} onChange={setSegment} />
      {SETTINGS_SEGMENT_ORDER.filter((key) => visited.has(key) || key === segment).map((key) => (
        <View key={key} testID={`settings-segment-${key}`} style={{ flex: 1, display: key === segment ? 'flex' : 'none' }}>
          <KeyboardAwareScrollView
            contentContainerStyle={{
              paddingHorizontal: SCREEN_GUTTER,
              paddingTop: SPACING.xl,
              paddingBottom: SPACING['3xl'],
              gap: SPACING['2xl'],
            }}
          >
            {key === 'app' ? <AppSegment /> : <AdvancedSegment active={screenActive && key === segment} />}
          </KeyboardAwareScrollView>
        </View>
      ))}
    </View>
  )
}
