import React, { useEffect, useMemo, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING } from '../theme/tokens.js'
import { useNotice } from './ui/confirm.js'
import { log } from '../lib/logger.js'
import {
  canInstall,
  hasUpdateLine,
  installNoticeKey,
  parseAppVersion,
  parseInstallResult,
  shellExtras,
  watchUpdateStatus,
  type ShellUpdateStatus,
} from '../auth/desktop-shell.js'

/**
 * "v<version> · Update and restart" under the login form, inside the desktop shell only.
 * The version shows when the shell reports one; the button only for an installable update.
 */
export function DesktopUpdateLine({ bridge }: { readonly bridge: object }): React.ReactElement | null {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const notice = useNotice()
  const extras = useMemo(() => shellExtras(bridge), [bridge])
  const [version, setVersion] = useState<string | null>(null)
  const [status, setStatus] = useState<ShellUpdateStatus | null>(null)
  const [installing, setInstalling] = useState(false)

  useEffect(() => {
    let alive = true
    extras.appVersion?.().then(
      (raw) => {
        if (alive) setVersion(parseAppVersion(raw))
      },
      () => undefined,
    )
    const watch = watchUpdateStatus(extras, setStatus)
    return () => {
      alive = false
      watch.stop()
    }
  }, [extras])

  if (!hasUpdateLine(version, extras, status)) return null
  const showButton = extras.installUpdate !== undefined && canInstall(status)

  const install = async (): Promise<void> => {
    if (extras.installUpdate === undefined || installing) return
    setInstalling(true)
    try {
      const result = parseInstallResult(await extras.installUpdate())
      const key = installNoticeKey(result)
      if (key !== null) {
        log.warn('login', 'Desktop update did not start', { status: result.status })
        notice({ title: t('v2.login.desktopUpdate.title'), message: t(key) })
      }
    } catch (err) {
      log.warn('login', 'Desktop update request failed', { message: err instanceof Error ? err.message : String(err) })
      notice({ title: t('v2.login.desktopUpdate.title'), message: t('v2.login.desktopUpdate.failed') })
    } finally {
      setInstalling(false)
    }
  }

  const versionLabel = version === null ? '' : ['v', version].join('')

  return (
    <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: SPACING.md }}>
      {version !== null && <Text style={{ color: colors.foregroundSubtle, fontSize: 13 }}>{versionLabel}</Text>}
      {version !== null && showButton && <Text style={{ color: colors.foregroundSubtle, fontSize: 13 }}>·</Text>}
      {showButton && (
        <Pressable accessibilityRole="button" disabled={installing} onPress={() => void install()}>
          <Text style={{ color: colors.primary, fontSize: 13, opacity: installing ? 0.5 : 1 }}>
            {t('v2.login.desktopUpdate.install')}
          </Text>
        </Pressable>
      )}
    </View>
  )
}
