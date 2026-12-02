/**
 * MediaCapsule — the floating section nav of the media surface (Home · Series ·
 * Movies), the shape of the shell's bottom bar: a glass capsule over the page.
 * Only sections that have data are listed; today that is the three the library
 * serves. Pages add `MEDIA_CAPSULE_FOOTPRINT` to their bottom padding.
 */
import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { usePathname, useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { GlassSurface } from '../../components/ui/GlassSurface.js'
import { hapticTap } from '../../lib/haptics.js'
import { Clapperboard, Home, Tv, type LucideIcon } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { activeMediaSection, MEDIA_SECTIONS, type MediaSection } from '../media-routes.js'

export const MEDIA_CAPSULE_TEST_ID = 'media-capsule'
const CAPSULE_HEIGHT = 64
const CAPSULE_MARGIN = SPACING.xl
/** How far page content must stay clear of the capsule, above the home indicator. */
export const MEDIA_CAPSULE_FOOTPRINT = CAPSULE_HEIGHT + CAPSULE_MARGIN * 2

const ICONS: Readonly<Record<MediaSection, LucideIcon>> = { home: Home, series: Tv, movies: Clapperboard }

export function MediaCapsule(): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const router = useRouter()
  const pathname = usePathname()
  const insets = useSafeAreaInsets()
  const active = activeMediaSection(pathname)
  return (
    <GlassSurface
      variant="bar"
      testID={MEDIA_CAPSULE_TEST_ID}
      style={[styles.capsule, { left: CAPSULE_MARGIN, right: CAPSULE_MARGIN, bottom: CAPSULE_MARGIN + insets.bottom, height: CAPSULE_HEIGHT }]}
      contentStyle={styles.row}
    >
      {MEDIA_SECTIONS.map((section) => {
        const on = section.id === active
        const Icon = ICONS[section.id]
        const ink = on ? colors.primaryForeground : colors.foregroundMuted
        return (
          <Pressable
            key={section.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={t(section.labelKey)}
            style={[styles.item, on ? { backgroundColor: colors.primary } : null]}
            onPress={() => {
              if (on) return
              hapticTap()
              router.replace(section.href)
            }}
          >
            <Icon size={20} color={ink} />
            <Text style={[styles.label, { color: ink }]}>{t(section.labelKey)}</Text>
          </Pressable>
        )
      })}
    </GlassSurface>
  )
}

const styles = StyleSheet.create({
  capsule: { position: 'absolute' },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING.sm, height: CAPSULE_HEIGHT },
  item: { flex: 1, height: 52, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center', gap: SPACING.xs },
  label: { fontSize: TYPOGRAPHY.size.xs, fontWeight: TYPOGRAPHY.weight.medium },
})
