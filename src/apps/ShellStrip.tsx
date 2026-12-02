/**
 * ShellStrip — the slim strip (40 px) over a framed app on a phone and on a native tablet:
 * [avatar] [back] app name · route badge · [reload]. The avatar is there only where no rail
 * carries it. Back goes back inside the app while the frame really moves back, and at the app's
 * root returns to the previous screen, or to the Cameras tab when there is none. Nothing of the
 * framed app's own navigation is drawn here: the app owns it.
 *
 * A desktop web window has no strip (the rail is the shell there); the caller does not mount it.
 */
import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { HeaderBackButton } from '../components/ScreenHeader.js'
import { Badge } from '../components/ui/Badge.js'
import { hapticTap } from '../lib/haptics.js'
import { RotateCw } from '../lib/icons.js'
import { backOrCameras } from '../navigation/back-or-cameras.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING } from '../theme/tokens.js'
import { frameController } from './frame-controller.js'
import { SHELL_STRIP_HEIGHT, stripHasAvatar } from './shell-model.js'
import { ShellAvatarButton } from './ShellAvatarButton.js'

export interface ShellStripProps {
  readonly title: string
  /** `null` while the route is not known: no badge rather than a wrong one. */
  readonly local: boolean | null
  /** The shell rail is drawn: it carries the avatar, the strip does not. */
  readonly railShown: boolean
  readonly onReload?: () => void
}

export function ShellStrip({ title, local, railShown, onReload }: ShellStripProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const onBack = (): void => {
    void frameController.back().then((moved) => {
      if (!moved) backOrCameras(router)
    })
  }
  return (
    <View
      testID="shell-strip"
      style={[
        styles.strip,
        {
          paddingTop: insets.top,
          height: SHELL_STRIP_HEIGHT + insets.top,
          paddingLeft: SPACING.lg + (railShown ? 0 : insets.left),
          paddingRight: SPACING.lg + insets.right,
          backgroundColor: colors.backgroundElevated,
          borderBottomColor: colors.border,
        },
      ]}
    >
      {stripHasAvatar({ railShown }) ? <ShellAvatarButton kind="full" /> : null}
      <HeaderBackButton size={32} testID="app-strip-back" onPress={onBack} />
      <Text numberOfLines={1} style={[styles.title, { color: colors.foreground }]}>
        {title}
      </Text>
      {local === null ? null : (
        <Badge size="sm" tone={local ? 'success' : 'warning'} label={t(local ? 'v2.apps.routeLocal' : 'v2.apps.routeRemote')} />
      )}
      <View style={styles.spacer} />
      {onReload !== undefined ? (
        <Pressable
          testID="app-strip-reload"
          onPress={() => {
            hapticTap()
            onReload()
          }}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t('v2.apps.reload')}
          style={styles.icon}
        >
          <RotateCw size={18} color={colors.foregroundMuted} />
        </Pressable>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  icon: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 15, fontWeight: '700', flexShrink: 1 },
  spacer: { flex: 1 },
})
