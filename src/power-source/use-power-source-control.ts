/**
 * use-power-source-control — the power source of a device as every surface drives it: the camera panel's row and the
 * device page's Power page. One reading of the state, one set of commands, one wording of what came back.
 *
 * What cuts the power (Power off, Restart) asks first; Power on does not. A refusal is a typed answer read as text, never
 * thrown. A failed read is `unknown`, never "no power source".
 */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useConfirm } from '../components/ui/confirm.js'
import { powerSwitchState, type PowerSourceAction, type PowerSourceActionResult } from '../data/power-source.js'
import { usePowerSourceAction, usePowerSourceStatus } from '../data/use-power-source.js'
import { commandErrorText } from '../lib/command-error-text.js'
import { hapticAction } from '../lib/haptics.js'

export const POWER_STATE_KEYS = {
  on: 'v2.powerSource.state.on',
  off: 'v2.powerSource.state.off',
  unknown: 'v2.powerSource.state.unknown',
  restarting: 'v2.powerSource.state.restarting',
} as const

/** Reasons the hub names; any other falls back to the hub's own sentence. */
const REFUSAL_KEYS: Readonly<Record<string, string>> = {
  'switch-offline': 'v2.powerSource.refused.switchOffline',
  'switch-unknown': 'v2.powerSource.refused.switchUnknown',
  'switch-missing': 'v2.powerSource.refused.switchMissing',
  'restart-in-progress': 'v2.powerSource.refused.restartInProgress',
  'switch-call-failed': 'v2.powerSource.refused.switchCallFailed',
  'not-settable': 'v2.powerSource.refused.notSettable',
  'no-power-source': 'v2.powerSource.refused.noPowerSource',
}

/** What stops while the power is off: a camera's pictures, or the device itself. */
const CONFIRM_KEYS = {
  camera: { restart: 'v2.powerSource.restartMessage', off: 'v2.powerSource.powerOffMessage' },
  device: { restart: 'v2.powerSource.restartMessageDevice', off: 'v2.powerSource.powerOffMessageDevice' },
} as const

export interface PowerSourceControl {
  /** `pending` = not asked or not answered; `absent` = the hub ANSWERED there is none. */
  readonly presence: 'pending' | 'absent' | 'present'
  readonly state: keyof typeof POWER_STATE_KEYS
  /** The read failed: the state is not known and the buttons are inert. */
  readonly unreadable: boolean
  readonly switchName: string | null
  readonly inert: boolean
  /** The switch ANSWERED it only reports: no on / off, the restart stays. */
  readonly reportsOnly: boolean
  /** From on it powers off, from off it powers on; `null` = no direction to claim. */
  readonly toggleAction: Exclude<PowerSourceAction, 'forceRestart'> | null
  readonly busy: 'toggle' | 'restart' | null
  readonly outcome: { readonly text: string; readonly failed: boolean } | null
  readonly toggle: () => void
  readonly restart: () => void
}

export function usePowerSourceControl(deviceId: number, wording: keyof typeof CONFIRM_KEYS): PowerSourceControl {
  const { t } = useTranslation()
  const confirm = useConfirm()
  const status = usePowerSourceStatus(deviceId)
  const action = usePowerSourceAction(deviceId)
  const [outcome, setOutcome] = useState<PowerSourceControl['outcome']>(null)

  const data = status.isError ? null : (status.data ?? null)
  const unreadable = status.isError
  const presence = unreadable ? 'present' : status.isPending ? 'pending' : data === null || !data.linked ? 'absent' : 'present'
  const restarting = data !== null && data.restartInProgress
  const switchState = data === null ? 'unknown' : powerSwitchState(data)
  const toggleAction = switchState === 'on' ? 'powerOff' : switchState === 'off' ? 'powerOn' : null

  const describe = (result: PowerSourceActionResult): string => {
    if (result.accepted) return t('v2.powerSource.accepted')
    const key = REFUSAL_KEYS[result.reason]
    return key !== undefined ? t(key) : result.message || t('v2.powerSource.refused.generic')
  }
  const run = (which: PowerSourceAction): void => {
    hapticAction()
    setOutcome(null)
    action.mutate(which, {
      onSuccess: (result) => setOutcome({ text: describe(result), failed: !result.accepted }),
      onError: (error) => setOutcome({ text: commandErrorText(t, error, t('v2.powerSource.failed')), failed: true }),
    })
  }
  const askThenRun = async (which: 'powerOff' | 'forceRestart'): Promise<void> => {
    const restartAsked = which === 'forceRestart'
    const ok = await confirm({
      title: t(restartAsked ? 'v2.powerSource.restartTitle' : 'v2.powerSource.powerOffTitle'),
      message: t(restartAsked ? CONFIRM_KEYS[wording].restart : CONFIRM_KEYS[wording].off),
      confirmLabel: t(restartAsked ? 'v2.powerSource.restart' : 'v2.powerSource.powerOff'),
      destructive: true,
    })
    if (ok) run(which)
  }

  return {
    presence,
    state: restarting ? 'restarting' : switchState,
    unreadable,
    switchName: data?.switchName ?? null,
    inert: data === null || restarting || action.isPending,
    reportsOnly: data !== null && data.switchSettable === false,
    toggleAction,
    busy: !action.isPending ? null : action.variables === 'forceRestart' ? 'restart' : 'toggle',
    outcome,
    toggle: () => {
      if (toggleAction === 'powerOff') void askThenRun('powerOff')
      else if (toggleAction === 'powerOn') run('powerOn')
    },
    restart: () => void askThenRun('forceRestart'),
  }
}

/** What the on / off button does now, in words. */
export function powerToggleLabelKey(action: PowerSourceControl['toggleAction']): string {
  if (action === 'powerOff') return 'v2.powerSource.powerOff'
  return action === 'powerOn' ? 'v2.powerSource.powerOn' : 'v2.powerSource.toggleUnknown'
}
