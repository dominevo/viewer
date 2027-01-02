/**
 * AppShortcutsBridge — keeps the shortcut widget's app list (the app group) equal to the apps the shell lists on the
 * bound hub (planning#1824). Written each time the hub answers its list, in the language the app shows it; a failed read
 * writes nothing. The native side drops a server's list with its credential (sign-out, another person, server removed),
 * and the next answer writes it again. iOS only; a no-op on a binary built before the widget. Renders nothing.
 */
import { useEffect, useMemo } from 'react'
import { Platform } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { AppLabel } from '@dominevo/types'

import { useServer } from '../../app/ServerProvider.js'
import { useAppCatalog } from '../../data/use-apps.js'
import { log } from '../../lib/logger.js'
import { useRegisteredSlotHubKey } from '../../notifications/registration/use-registered-slot.js'
import { useAppPrefsStore } from '../../store/app-prefs-store.js'
import { useActiveServerId } from '../../store/server-scope.js'
import { appShortcutHandOver } from './app-shortcuts.js'

export function AppShortcutsBridge(): null {
  const { t } = useTranslation()
  const { catalog } = useAppCatalog()
  const { server, token } = useServer()
  const prefs = useAppPrefsStore((s) => s.prefs)
  const hubKey = useActiveServerId()
  // The slot the credential was registered in: a hub on the legacy slot is written as `null`.
  const slotHubKey = useRegisteredSlotHubKey(hubKey)
  const serverUrl = server !== null && server.id === hubKey ? server.serverUrl : null

  const handOver = useMemo(() => {
    if (serverUrl === null) return null
    const translate = (label: AppLabel): string => t(label.key, { defaultValue: label.fallback })
    return appShortcutHandOver({ catalog, translate, prefs, platform: Platform.OS, serverUrl, token })
  }, [catalog, t, prefs, serverUrl, token])

  useEffect(() => {
    if (Platform.OS !== 'ios' || handOver === null || slotHubKey === undefined) return
    void (async () => {
      try {
        await (await import('dominevo-push-kit')).writeAppShortcuts(slotHubKey, handOver.apps, handOver.pictureHeaders)
      } catch (error: unknown) {
        // The widget keeps the list it had; the next answer of the hub writes again.
        log.warn('widgets', 'the app list was not written for the shortcut widget', { error: error instanceof Error ? error.message : String(error) }) // i18n-ok: log detail
      }
    })()
  }, [handOver, slotHubKey])

  return null
}
