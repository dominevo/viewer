/**
 * LiveProtocolLink: from a live picture that has not come for long to the one choice that may bring it, the live
 * protocol of this device in the Cameras settings. Shown under the reason, wherever a host writes that.
 */
import React from 'react'
import { Pressable, Text } from 'react-native'
import { router } from 'expo-router'
import { useTranslation } from 'react-i18next'

import { useTheme } from '../theme/theme-provider.js'

/** `?show=` of the Cameras settings (`screens/SettingsScreen`). */
export const LIVE_PROTOCOL_ROW = 'live-protocol'
export const LIVE_PROTOCOL_HREF = `/settings?show=${LIVE_PROTOCOL_ROW}` as const

export function LiveProtocolLink({ fontSize }: { readonly fontSize: number }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <Pressable accessibilityRole="link" hitSlop={8} onPress={() => router.push(LIVE_PROTOCOL_HREF)}>
      <Text style={{ color: colors.primary, fontSize, fontWeight: '600' }}>{t('v2.live.changeProtocol')}</Text>
    </Pressable>
  )
}
