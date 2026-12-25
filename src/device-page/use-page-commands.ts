/**
 * use-page-commands — the one sender of a device page: which command is running, which one failed and why.
 *
 * One command at a time. A command counts as running until the page has read the device back, so a control never jumps
 * to its old value in between. A command the model wants confirmed asks first; a refusal keeps the hub's own reason and
 * is shown at the control it belongs to.
 */
import { useCallback, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { HeroAction, HeroCall } from '@dominevo/types'

import { fireControlHaptic } from '../components/camera/accessory-controls/control-atoms.js'
import { useConfirm } from '../components/ui/confirm.js'
import { useHeroCaller } from '../hero/use-hero.js'
import { callWithValue, type ValueControl } from './hero-args.js'

export interface PageCommands {
  /** The control whose command is running; the others wait. */
  readonly runningId: string | null
  readonly failed: { readonly id: string; readonly reason: string } | null
  readonly run: (id: string, action: HeroAction) => Promise<void>
  readonly set: (control: ValueControl, value: string | number) => Promise<void>
}

interface ConfirmKeys {
  readonly title: string
  readonly message: string
  readonly action: string
}

const CONFIRM_KEYS = {
  'off-while-running': { title: 'v2.devicePage.confirm.offWhileRunning.title', message: 'v2.devicePage.confirm.offWhileRunning.message', action: 'v2.devicePage.confirm.offWhileRunning.action' },
  unlock: { title: 'v2.devicePage.confirm.unlock.title', message: 'v2.devicePage.confirm.unlock.message', action: 'v2.devicePage.confirm.unlock.action' },
  install: { title: 'v2.devicePage.confirm.install.title', message: 'v2.devicePage.confirm.install.message', action: 'v2.devicePage.confirm.install.action' },
  press: { title: 'v2.devicePage.confirm.press.title', message: 'v2.devicePage.confirm.press.message', action: 'v2.devicePage.confirm.press.action' },
} as const satisfies Record<NonNullable<HeroAction['confirm']>, ConfirmKeys>

export function usePageCommands(deviceId: number): PageCommands {
  const { t } = useTranslation()
  const confirm = useConfirm()
  const { runCall, error } = useHeroCaller(deviceId)
  const [runningId, setRunningId] = useState<string | null>(null)
  const [lastId, setLastId] = useState<string | null>(null)
  const busy = useRef(false)

  const send = useCallback(
    async (id: string, call: HeroCall): Promise<void> => {
      if (busy.current) return
      busy.current = true
      setRunningId(id)
      setLastId(id)
      try {
        await runCall(call)
      } finally {
        busy.current = false
        setRunningId(null)
      }
    },
    [runCall],
  )

  const run = useCallback(
    async (id: string, action: HeroAction): Promise<void> => {
      if (action.confirm !== null) {
        const words = CONFIRM_KEYS[action.confirm]
        const sure = await confirm({
          title: t(words.title),
          message: t(words.message),
          confirmLabel: t(words.action),
          destructive: action.confirm === 'off-while-running',
        })
        if (!sure) return
      }
      fireControlHaptic('action')
      await send(id, action.call)
    },
    [confirm, send, t],
  )

  const set = useCallback(
    async (control: ValueControl, value: string | number): Promise<void> => {
      fireControlHaptic('tap')
      await send(control.id, callWithValue(control, value))
    },
    [send],
  )

  return { runningId, failed: error !== null && lastId !== null ? { id: lastId, reason: error } : null, run, set }
}
