/**
 * AlarmUnreadNote — which rules set the alarm off could not be checked. Where reading the Actions again may
 * answer it (an administrator whose read failed), a button does that.
 */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Button } from '../../components/ui/Button.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import type { AlarmUnread } from './use-alerts.js'

export function AlarmUnreadNote({ unread }: { readonly unread: AlarmUnread }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <View style={styles.note}>
      <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.sm }} testID="alerts-alarm-unread">
        {t('v2.alerts.alarmUnread')}
      </Text>
      {unread.retry === undefined ? null : <Button kind="secondary" label={t('common.retry')} onPress={unread.retry} testID="alerts-alarm-retry" />}
    </View>
  )
}

const styles = StyleSheet.create({
  note: { paddingHorizontal: SPACING.xs, gap: SPACING.md, alignItems: 'flex-start' },
})
