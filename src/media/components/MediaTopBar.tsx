/**
 * MediaTopBar — the top bar of the media sections, the shell's HomeBar shape:
 * the avatar (it opens the shell sheet with the apps) at the left on a phone,
 * the section title, then Search and Settings. Beside the shell rail (wide) the
 * rail carries the avatar, so the title starts at the left.
 */
import React, { useMemo } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ShellAvatarButton } from '../../apps/ShellAvatarButton.js'
import { useShellRailShown } from '../../apps/use-shell.js'
import { hapticTap } from '../../lib/haptics.js'
import { Search, Settings } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY, type ColorTokens } from '../../theme/tokens.js'
import { MEDIA_SEARCH, MEDIA_SETTINGS } from '../media-routes.js'

export const MEDIA_TOP_BAR_TEST_ID = 'media-top-bar'
const BAR_HEIGHT = 48
const HIT = 44

export interface MediaTopBarProps {
  readonly title: string
}

export function MediaTopBar({ title }: MediaTopBarProps): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const railShown = useShellRailShown()
  const styles = useMemo(() => createStyles(colors), [colors])
  return (
    <View
      testID={MEDIA_TOP_BAR_TEST_ID}
      style={[styles.bar, { height: BAR_HEIGHT + insets.top, paddingTop: insets.top, paddingHorizontal: SPACING.md }]}
    >
      {railShown ? <Text style={styles.leftTitle} numberOfLines={1} accessibilityRole="header">{title}</Text> : <ShellAvatarButton kind="full" />}
      {railShown ? null : (
        <View style={[styles.centre, { top: insets.top }]} pointerEvents="none">
          <Text style={styles.centreTitle} numberOfLines={1} accessibilityRole="header">{title}</Text>
        </View>
      )}
      <View style={styles.spacer} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('media.search.open')}
        hitSlop={4}
        style={styles.hit}
        onPress={() => {
          hapticTap()
          router.push(MEDIA_SEARCH)
        }}
      >
        <Search size={22} color={colors.foreground} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('media.settings.title')}
        hitSlop={4}
        style={styles.hit}
        onPress={() => {
          hapticTap()
          router.push(MEDIA_SETTINGS)
        }}
      >
        <Settings size={22} color={colors.foreground} />
      </Pressable>
    </View>
  )
}

const createStyles = (colors: ColorTokens) =>
  StyleSheet.create({
    bar: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.background },
    spacer: { flex: 1 },
    hit: { width: HIT, height: HIT, alignItems: 'center', justifyContent: 'center' },
    centre: { position: 'absolute', left: 0, right: 0, height: BAR_HEIGHT, alignItems: 'center', justifyContent: 'center' },
    centreTitle: { color: colors.foreground, fontSize: 18, fontWeight: TYPOGRAPHY.weight.bold },
    leftTitle: { color: colors.foreground, fontSize: 18, fontWeight: TYPOGRAPHY.weight.bold, paddingLeft: SPACING.md },
  })
