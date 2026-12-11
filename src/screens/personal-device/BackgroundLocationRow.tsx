/**
 * "Position with the app closed": the switch behind the OS "Always" grant, off by default (planning#1120).
 * Drawn only while location reporting is on; the explanation card under it appears when the switch is on but the
 * phone still allows "While using" only.
 */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { ToggleRow } from '../../components/ui/ToggleRow.js'
import { Radar } from '../../lib/icons.js'
import { backgroundSwitchShown, setBackgroundLocation } from '../../personal-device/background-switch.js'
import { syncBackgroundDelivery } from '../../personal-device/runtime.js'
import { patchPersonalDeviceSettings } from '../../personal-device/settings-store.js'
import type { LocationPermissionView } from '../../personal-device/use-personal-device.js'

export interface BackgroundLocationRowProps {
  /** The stored choice; what is drawn also needs the OS grant. */
  readonly choice: boolean | null
  readonly permission: Pick<LocationPermissionView, 'request' | 'snapshot'>
  readonly last?: boolean
}

export function BackgroundLocationRow({ choice, permission, last }: BackgroundLocationRowProps): React.JSX.Element {
  const { t } = useTranslation()
  // save-discard: a live device control; it takes effect on the tap, as in Settings.
  const change = (on: boolean): void => {
    void setBackgroundLocation({ request: permission.request, patch: patchPersonalDeviceSettings, sync: syncBackgroundDelivery }, on)
  }
  return (
    <ToggleRow
      icon={Radar}
      label={t('v2.personalDevice.rowBackground')}
      description={t('v2.personalDevice.rowBackgroundDesc')}
      value={backgroundSwitchShown(choice, permission.snapshot)}
      onValueChange={change}
      switchTestID="personal-device-background"
      haptic="action"
      last={last}
    />
  )
}
