/**
 * MotionTriggerToggle — the inline "On motion" toggle for an accessory row.
 *
 * Mirrors admin-ui's `OnMotionToggle` (DeviceItemActions): when an accessory
 * advertises the `motion-trigger` cap, this control lets the operator arm/disarm
 * the firmware behaviour "activate this accessory when the parent camera detects
 * motion". It is INDEPENDENT of the row's primary control (a siren shows both a
 * `switch` on/off pill AND this toggle) — toggling it on does NOT switch the
 * accessory on; it instructs the camera firmware to flip it when motion fires.
 *
 * Reads `motionTrigger.getStatus({ deviceId })` (`{ enabled }`) and writes
 * `motionTrigger.setMotionTrigger({ deviceId, enabled })` via the shared cap
 * mutator, disabling itself while in-flight and refetching after.
 */
import React, { useCallback } from 'react'
import { Activity } from '../../../lib/icons.js'
import { useTranslation } from 'react-i18next'
import { useMotionTriggerStatus, useCapMutator } from '../../../data/use-accessory-controls.js'
import { IconButton, PillButton, ControlSpinner } from './control-atoms.js'
import { UnknownOnOffPills, UnknownOnOffSegments } from './unknown-state.js'

export interface MotionTriggerToggleProps {
  readonly deviceId: number
  /** False when the accessory is offline — the toggle renders disabled. */
  readonly online: boolean
  /** Icon-only: a segment of the device's `IconButtonGroup` (the label stays as the accessibility label). */
  readonly iconOnly?: boolean
}

export function MotionTriggerToggle({ deviceId, online, iconOnly = false }: MotionTriggerToggleProps) {
  const { t } = useTranslation()
  const status = useMotionTriggerStatus(deviceId, online)
  const mutator = useCapMutator(deviceId)
  // `null` = unknown: the setting is shown as an explicit On / Off pair, never as off.
  const on = status.data?.enabled ?? null
  const send = useCallback(
    async (enabled: boolean) => {
      await mutator.run('motionTrigger', 'setMotionTrigger', { enabled })
      void status.refetch()
    },
    [mutator, status],
  )
  if (status.isLoading && !status.data) return <ControlSpinner />
  const disabled = !online || mutator.pending
  if (on === null) {
    const name = t('v2.accessories.onMotion')
    const pair = {
      disabled,
      onLabel: `${name}: ${t('v2.accessories.on')}`,
      offLabel: `${name}: ${t('v2.accessories.off')}`,
      onOn: () => void send(true),
      onOff: () => void send(false),
    }
    return iconOnly ? <UnknownOnOffSegments {...pair} /> : <UnknownOnOffPills {...pair} />
  }
  const toggle = () => send(!on)
  if (iconOnly) {
    return (
      <IconButton
        label={t('v2.accessories.onMotion')}
        icon={Activity}
        active={on}
        disabled={!online || mutator.pending}
        onPress={() => void toggle()}
      />
    )
  }
  return (
    <PillButton
      label={t('v2.accessories.onMotion')}
      icon={Activity}
      active={on}
      disabled={!online || mutator.pending}
      onPress={() => void toggle()}
    />
  )
}
