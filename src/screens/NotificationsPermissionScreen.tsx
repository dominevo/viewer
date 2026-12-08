/**
 * Pre-permission screen for notifications (`/notifications-permission`).
 *
 * Says what the phone is about to become before iOS asks, because iOS asks
 * once. A refusal turns the same screen into the "denied" state with a button
 * to the phone's Settings (the pattern of every denied permission here).
 */
import React, { useEffect, useState } from 'react'
import { Linking, Text, View } from 'react-native'
import { Redirect, useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { ScreenHeader } from '../components/ScreenHeader.js'
import { Button } from '../components/ui/Button.js'
import { KeyboardAwareScrollView } from '../components/ui/KeyboardInset.js'
import { useAppForeground } from '../hooks/use-screen-active.js'
import { TriangleAlert } from '../lib/icons.js'
import { notificationsSupported } from '../notifications/native-support.js'
import { NOTIFICATION_POINT_KEYS } from '../notifications/notifications-row.js'
import { useNotificationsStore } from '../notifications/notifications-store.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SCREEN_GUTTER, SPACING, TYPOGRAPHY } from '../theme/tokens.js'

/** A deep link to this route on web, Android or an old binary goes home: there is nothing to ask. */
export function NotificationsPermissionScreen(): React.JSX.Element {
  return notificationsSupported() ? <PermissionBody /> : <Redirect href="/" />
}

function PermissionBody(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const router = useRouter()
  const foreground = useAppForeground()
  const permission = useNotificationsStore((s) => s.permission)
  const refresh = useNotificationsStore((s) => s.refresh)
  const enable = useNotificationsStore((s) => s.enable)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  // Back from the phone's Settings with the permission changed.
  useEffect(() => {
    if (foreground) void refresh()
  }, [foreground, refresh])

  const close = (): void => {
    if (router.canGoBack()) router.back()
    else router.replace('/')
  }

  const handleEnable = (): void => {
    setBusy(true)
    setFailed(false)
    void (async () => {
      try {
        const outcome = await enable()
        if (outcome === 'enabled') close()
        else setFailed(outcome === 'failed')
      } finally {
        setBusy(false)
      }
    })()
  }

  const denied = permission === 'denied'

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScreenHeader title={t('v2.notifications.title')} />
      <KeyboardAwareScrollView
        contentContainerStyle={{
          paddingHorizontal: SCREEN_GUTTER,
          paddingTop: SPACING.xl,
          paddingBottom: SPACING['3xl'],
          gap: SPACING.xl,
        }}
      >
        <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.lg, lineHeight: 22 }}>
          {t('v2.notifications.intro')}
        </Text>

        {denied ? (
          <View
            testID="notifications-denied"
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
              <Text style={{ color: colors.foreground, fontSize: TYPOGRAPHY.size.lg, fontWeight: '600' }}>
                {t('v2.notifications.deniedTitle')}
              </Text>
            </View>
            <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.md, lineHeight: 20 }}>
              {t('v2.notifications.deniedBody')}
            </Text>
            <Button
              kind="primary"
              size="lg"
              label={t('v2.notifications.openSettings')}
              onPress={() => void Linking.openSettings()}
              testID="notifications-open-settings"
            />
          </View>
        ) : (
          <>
            <View style={{ gap: SPACING.md }}>
              {NOTIFICATION_POINT_KEYS.map((key) => (
                <View
                  key={key}
                  style={{
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    borderWidth: 1,
                    borderRadius: RADIUS.lg,
                    padding: SPACING.xl,
                    gap: SPACING.xs,
                  }}
                >
                  <Text style={{ color: colors.foreground, fontSize: TYPOGRAPHY.size.lg, fontWeight: '600' }}>
                    {t(`v2.notifications.pointTitle_${key}`)}
                  </Text>
                  <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.md, lineHeight: 20 }}>
                    {t(`v2.notifications.pointBody_${key}`)}
                  </Text>
                </View>
              ))}
            </View>
            <Text style={{ color: colors.foregroundSubtle, fontSize: TYPOGRAPHY.size.sm, lineHeight: 18 }}>
              {t('v2.notifications.footnote')}
            </Text>
            {failed ? (
              <Text testID="notifications-failed" style={{ color: colors.danger, fontSize: TYPOGRAPHY.size.md }}>
                {t('v2.notifications.failed')}
              </Text>
            ) : null}
            <View style={{ gap: SPACING.md }}>
              <Button
                kind="primary"
                size="lg"
                label={t('v2.notifications.enable')}
                onPress={handleEnable}
                busy={busy}
                testID="notifications-enable"
              />
              <Button kind="secondary" size="lg" label={t('v2.notifications.notNow')} onPress={close} testID="notifications-not-now" />
            </View>
          </>
        )}
        {denied ? <Button kind="secondary" size="lg" label={t('v2.notifications.notNow')} onPress={close} /> : null}
      </KeyboardAwareScrollView>
    </View>
  )
}
