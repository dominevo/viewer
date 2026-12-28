/**
 * CameraAlertsLink — the row of the camera controls that says how many alerts this camera has on for the
 * person, and opens its page in Alerts (planning#1504).
 */
import React from 'react'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'

import { rulesOfCamera } from '../../alerts/alerts-model.js'
import { myDeviceStopState, useMyDeviceStops } from '../../data/use-my-device-stop.js'
import { Bell } from '../../lib/icons.js'
import { cameraAlertsHref } from '../../navigation/rule-routes.js'
import { useAlerts } from '../../screens/alerts/use-alerts.js'
import { Row } from '../ui/Row.js'
import { Section } from '../ui/Section.js'

export interface CameraAlertsLinkProps {
  readonly deviceId: number
  /** Close the sheet this row is in: the page opens under it otherwise. */
  readonly onLeave: () => void
}

export function CameraAlertsLink({ deviceId, onLeave }: CameraAlertsLinkProps): React.JSX.Element {
  const { t } = useTranslation()
  const router = useRouter()
  const alerts = useAlerts()
  const stop = myDeviceStopState(useMyDeviceStops(), deviceId)

  // Nothing is said until it is known: no count while reading, and none after a failure.
  const value = (): string | undefined => {
    if (stop.kind === 'known' && (stop.stopped || stop.mutedForAll)) return t('v2.alerts.stopped')
    if (alerts.status !== 'ready') return undefined
    return t('v2.alerts.active', { count: rulesOfCamera(alerts.input, deviceId).filter((rule) => rule.enabled).length })
  }

  return (
    <Section title={t('nav.alerts')} testID="camera-controls-alerts">
      <Row
        label={t('v2.alerts.controlsRow')}
        value={value()}
        icon={Bell}
        onPress={() => {
          onLeave()
          router.push(cameraAlertsHref(deviceId))
        }}
        last
        testID="camera-controls-alerts-link"
      />
    </Section>
  )
}
