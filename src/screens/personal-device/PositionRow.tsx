/**
 * "Location" in Settings → This device: what the phone allows, why it matters, and a tap that opens the phone's
 * settings (or asks, or turns a stored "off" on). What it says is decided by `personal-device/position-row.ts`.
 */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { Row } from '../../components/ui/Row.js'
import { MapPin } from '../../lib/icons.js'
import { openPhoneSettings } from '../../personal-device/location-permission.js'
import { positionRow, type PositionRowAction } from '../../personal-device/position-row.js'
import type { PersonalDeviceSettings } from '../../personal-device/settings.js'
import type { LocationPermissionView } from '../../personal-device/use-personal-device.js'
import { sendPosition } from '../../personal-device/use-position-consent.js'

export interface PositionRowProps {
  readonly settings: Pick<PersonalDeviceSettings, 'location'>
  readonly permission: Pick<LocationPermissionView, 'request' | 'snapshot' | 'read'>
}

export function PositionRow({ settings, permission }: PositionRowProps): React.JSX.Element | null {
  const { t } = useTranslation()
  const label = t('v2.personalDevice.rowLocation')
  if (!permission.read) return <Row icon={MapPin} label={label} testID="personal-device-position" />
  const view = positionRow(settings, permission.snapshot)
  if (view === null) return null
  const run: Readonly<Record<PositionRowAction, () => void>> = {
    request: () => sendPosition(permission.request),
    'turn-on': () => sendPosition(null),
    'open-settings': openPhoneSettings,
  }
  return <Row icon={MapPin} label={label} value={t(view.valueKey)} footnote={t(view.noteKey)} onPress={run[view.action]} testID="personal-device-position" />
}
