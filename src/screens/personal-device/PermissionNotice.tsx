/**
 * The explanation of a location permission state that limits reporting (refused, while-using only, approximate,
 * services off, not asked yet), with the one button that fixes it: the OS question or the phone's Settings.
 * The same card the notifications screen uses for a blocked permission.
 */
import React from 'react'
import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/Button.js'
import { TriangleAlert } from '../../lib/icons.js'
import { openPhoneSettings } from '../../personal-device/location-permission.js'
import { permissionNotice, type LocationPermissionState } from '../../personal-device/permission-state.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'

export interface PermissionNoticeProps {
  readonly state: LocationPermissionState
  readonly canAskAgain: boolean
  /** The "Position with the app closed" switch is on: "While using" is then short of what was asked. */
  readonly wantsAlways?: boolean
  readonly onRequest: () => void
  readonly testID?: string
}

export function PermissionNotice({ state, canAskAgain, wantsAlways = false, onRequest, testID }: PermissionNoticeProps): React.JSX.Element | null {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const notice = permissionNotice(state, canAskAgain, wantsAlways)
  if (notice === null) return null
  return (
    <View
      testID={testID ?? 'personal-device-permission-notice'}
      style={{
        backgroundColor: colors.surface,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: RADIUS.lg,
        padding: SPACING.xl,
        gap: SPACING.md,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.md }}>
        <TriangleAlert size={20} color={colors.warning} />
        <Text style={{ color: colors.foreground, fontSize: TYPOGRAPHY.size.lg, fontWeight: '600', flexShrink: 1 }}>{t(notice.titleKey)}</Text>
      </View>
      <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.md, lineHeight: 20 }}>{t(notice.bodyKey)}</Text>
      {notice.action === 'request' ? (
        <Button kind="primary" size="md" label={t('v2.personalDevice.perm.request')} onPress={onRequest} testID="personal-device-permission-request" />
      ) : null}
      {notice.action === 'open-settings' ? (
        <Button kind="secondary" size="md" label={t('v2.personalDevice.perm.openSettings')} onPress={openPhoneSettings} testID="personal-device-permission-settings" />
      ) : null}
    </View>
  )
}
