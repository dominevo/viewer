/**
 * use-siren-question — the question before a control outside the device page makes a siren sound. What makes one sound is
 * decided in `device-page/command-safety.ts`, for the page and for every row alike; here it is only asked. The page asks
 * through its own sender, which also withdraws the question when the page leaves the screen.
 */
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'

import { useConfirm } from '../components/ui/confirm.js'
import { soundsSiren, type CommandedDevice, type CommandedCall } from '../device-page/command-safety.js'

export interface NamedDevice extends CommandedDevice {
  readonly name: string
}

/** `true` = the command may go. `label` is what the control says it does. */
export type MayRun = (label: string, call: CommandedCall) => Promise<boolean>

export function useSirenQuestion({ type, role, name }: NamedDevice): MayRun {
  const { t } = useTranslation()
  const confirm = useConfirm()
  return useCallback<MayRun>(
    async (label, call) => {
      if (!soundsSiren({ type, role }, call)) return true
      return confirm({ title: `${label}: ${name}`, message: t('v2.devicePage.confirm.press.message'), confirmLabel: t('v2.devicePage.confirm.press.action') })
    },
    [confirm, name, role, t, type],
  )
}
