/**
 * "Switch to this server": makes a saved server the active one without a restart (the server page's one button).
 *
 * A full-page loader names the target until the outcome (`ServerSwitchLoader`); a server that holds no usable
 * session sends you to sign in at its address; a failure clears the loader and says why.
 */
import { useCallback } from 'react'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'

import { useServer } from '../app/ServerProvider.js'
import { useNotice } from '../components/ui/confirm.js'
import { serverDisplayName } from '../connection/hub-origin.js'
import { serverLabelOf } from '../connection/server-name.js'
import type { ServerConfig } from '../connection/server-store.js'
import { useAppStore } from './app-store.js'

/** What a server is called on screen: its own name, else its label, else its host. */
export function serverTitle(server: ServerConfig): string {
  return server.name !== undefined ? serverLabelOf(server) : server.label !== '' ? server.label : serverDisplayName(server.serverUrl)
}

export function useSwitchToServer(): (server: ServerConfig) => void {
  const { t } = useTranslation()
  const router = useRouter()
  const { server: active, switchServer } = useServer()
  const notice = useNotice()
  const setServerSwitch = useAppStore((s) => s.setServerSwitch)

  return useCallback(
    (saved: ServerConfig): void => {
      if (saved.id === active?.id) return
      setServerSwitch({ name: serverTitle(saved) })
      void switchServer(saved.id)
        .then((outcome) => {
          if (outcome.status === 'needs-login') router.push({ pathname: '/add-server', params: { url: saved.serverUrl } })
          else if (outcome.status === 'switched') router.replace('/cameras')
          else if (outcome.status === 'unknown-server') notice({ title: t('v2.servers.switchFailed'), message: t('v2.servers.switchUnknown') })
        })
        .catch((e: unknown) => {
          notice({ title: t('v2.servers.switchFailed'), message: e instanceof Error ? e.message : String(e) })
        })
        .finally(() => setServerSwitch(null))
    },
    [active?.id, switchServer, router, notice, t, setServerSwitch],
  )
}
