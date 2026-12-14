/**
 * ShellAppBand — the apps of the phone shell sheet as one horizontal, scrollable band of tiles
 * (icon above the name). The tile width is fixed so about four fit a phone and the next one shows
 * past the edge: that is the only hint it scrolls, so no scroll indicator is drawn.
 */
import React from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { useAppStore } from './app-store.js'
import { useEditAppsStore } from './edit-apps-store.js'
import { AppIconView } from './AppIconView.js'
import type { ShellApp } from './shell-model.js'
import { AppIncompatMark } from './AppIncompatMark.js'

export const APP_TILE_WIDTH = 96
const APP_TILE_ICON_SIZE = 52

export interface ShellAppBandProps {
  readonly apps: readonly ShellApp[]
  readonly onSelect: (appId: string) => void
}

export function ShellAppBand({ apps, onSelect }: ShellAppBandProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const openSheet = useEditAppsStore((s) => s.openSheet)
  const closeShellSheet = useAppStore((s) => s.closeShellSheet)
  // The edit sheet replaces the shell sheet it was opened from.
  const openEditApps = (): void => {
    closeShellSheet()
    openSheet()
  }
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      testID="shell-sheet-apps-band"
      accessibilityLabel={t('v2.apps.apps')}
      contentContainerStyle={styles.content}
    >
      {apps.map((app) => (
        <Pressable
          key={app.id}
          testID={`shell-sheet-app-${app.id}`}
          onPress={() => onSelect(app.id)}
          onLongPress={openEditApps}
          accessibilityRole="button"
          accessibilityLabel={app.needsAppUpdate ? `${app.label}, ${t('v2.versions.needsUpdate')}` : app.label}
          aria-selected={app.selected}
        >
          <View
            style={[
              styles.tile,
              { borderColor: app.selected ? colors.primary : colors.border, backgroundColor: app.selected ? colors.surfaceHover : colors.surface },
            ]}
          >
            <AppIconView icon={app.icon} addonId={app.addonId} size={APP_TILE_ICON_SIZE} color={app.selected ? colors.primary : colors.foregroundMuted} />
            <Text numberOfLines={1} style={[styles.label, { color: app.selected ? colors.foreground : colors.foregroundMuted }]}>
              {app.label}
            </Text>
            {app.needsAppUpdate ? <AppIncompatMark /> : null}
          </View>
        </Pressable>
      ))}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: { gap: SPACING.md, paddingHorizontal: SPACING.xl, paddingVertical: SPACING.md },
  tile: {
    width: APP_TILE_WIDTH,
    alignItems: 'center',
    gap: SPACING.md,
    paddingVertical: SPACING.lg,
    paddingHorizontal: SPACING.md,
    borderWidth: 1,
    borderRadius: RADIUS.lg,
  },
  label: { fontSize: TYPOGRAPHY.size.xs, fontWeight: TYPOGRAPHY.weight.medium, textAlign: 'center', maxWidth: '100%' },
})
