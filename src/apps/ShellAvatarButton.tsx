/**
 * ShellAvatarButton — the user's avatar. It opens the ONE shell sheet: the phone's full one
 * (Activity, apps, General settings, account) from the home bar and the framed-app strip, the
 * account menu from the rail's foot. On a phone it also carries the Activity centre's state
 * (a progress ring while work runs, the running count, the "ready" dot): the same
 * `ActivityHaloOverlay` the inner header's menu button wears. On the rail the state is the
 * Activity button above it, so the rail's avatar stays plain.
 */
import React, { memo } from 'react'
import { Pressable, StyleSheet } from 'react-native'
import { useTranslation } from 'react-i18next'

import { ActivityHaloOverlay } from '../activity/ActivityHalo.js'
import { useMe } from '../data/use-me.js'
import { hapticTap } from '../lib/haptics.js'
import { AVATAR_SIZE, UserAvatar } from '../navigation/UserAvatar.js'
import { useActivitySignals } from '../activity/use-activity-signals.js'
import { useAppStore, type ShellSheetKind } from './app-store.js'

export const SHELL_AVATAR_TEST_ID = 'shell-avatar-button'

export interface ShellAvatarButtonProps {
  readonly kind: ShellSheetKind
}

export const ShellAvatarButton = memo(function ShellAvatarButton({ kind }: ShellAvatarButtonProps): React.JSX.Element {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const open = useAppStore((s) => s.shellSheet !== null)
  const openShellSheet = useAppStore((s) => s.openShellSheet)
  const signals = useActivitySignals(false)
  const hasState = signals.running > 0 || signals.unseen > 0
  return (
    <Pressable
      testID={SHELL_AVATAR_TEST_ID}
      onPress={() => {
        hapticTap()
        openShellSheet(kind)
      }}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={t('v2.apps.openMenu')}
      accessibilityHint={kind === 'full' && hasState ? signals.label : undefined}
      style={styles.hit}
    >
      <UserAvatar name={me?.username ?? null} />
      {kind === 'full' ? <ActivityHaloOverlay size={AVATAR_SIZE} signals={signals} /> : null}
    </Pressable>
  )
})

const styles = StyleSheet.create({
  hit: { width: AVATAR_SIZE, height: AVATAR_SIZE, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
})
