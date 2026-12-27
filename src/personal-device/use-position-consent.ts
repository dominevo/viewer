/** `position-consent.ts` bound to this app: the stores, the phone, the runtime and the app's dialog. */
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useConfirm } from '../components/ui/confirm.js'
import { log } from '../lib/logger.js'
import { readLocationSnapshot } from './location-permission.js'
import { askAboutPosition, turnPositionOn, type PositionConsentDeps } from './position-consent.js'
import { reportNow, syncBackgroundDelivery } from './runtime.js'
import { patchPersonalDeviceSettings, sameRegistrationHolder, usePersonalDeviceStore } from './settings-store.js'

const deps: PositionConsentDeps = {
  settings: () => {
    const { settings, loaded } = usePersonalDeviceStore.getState()
    return loaded ? settings : null
  },
  sameHolder: sameRegistrationHolder,
  snapshot: readLocationSnapshot,
  patch: patchPersonalDeviceSettings,
  start: async () => {
    await syncBackgroundDelivery()
    void reportNow('setup')
  },
}

function logged(run: Promise<void>): void {
  run.catch((error: unknown) => log.warn('personal-device', 'the choice about the position was not stored', { error: error instanceof Error ? error.message : String(error) }))
}

/** From a tap that asked for it; `request` shows the phone's own question, null where it needs none. */
export function sendPosition(request: (() => Promise<unknown>) | null): void {
  logged(turnPositionOn(deps, request))
}

/** Asks once while `open`; a question left behind (another hub, a sign-out, the app closed) is no answer. */
export function usePositionQuestion(open: boolean, hub: string): void {
  const { t } = useTranslation()
  const confirm = useConfirm()
  useEffect(() => {
    if (!open) return
    const left = new AbortController()
    const ask = async (): Promise<boolean | null> => {
      if (left.signal.aborted) return null
      const yes = await confirm({
        title: t('v2.personalDevice.position.askTitle'),
        message: t('v2.personalDevice.position.askBody', { hub }),
        confirmLabel: t('v2.personalDevice.position.askSend'),
        cancelLabel: t('v2.personalDevice.setup.notNow'),
        signal: left.signal,
      })
      return left.signal.aborted ? null : yes
    }
    logged(askAboutPosition(deps, ask))
    return () => left.abort()
  }, [open, hub, confirm, t])
}
