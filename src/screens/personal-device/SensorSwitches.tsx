/**
 * The switches that say what this phone tells the hub: on by default, then the optional readings. Drawn by the
 * Sensors screen and by step 2 of the first-run setup, so the two can never disagree. A row whose reading cannot
 * exist on this phone or binary is not drawn.
 */
import React from 'react'
import { Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Section } from '../../components/ui/Section.js'
import { ToggleRow } from '../../components/ui/ToggleRow.js'
import { Activity, Battery, Footprints, Gauge, HardDrive, MapPin, Sun, Wifi } from '../../lib/icons.js'
import { log } from '../../lib/logger.js'
import { loadSensors, type SensorSupport } from '../../personal-device/native.js'
import { canReadLocation, type LocationPermissionState } from '../../personal-device/permission-state.js'
import { syncBackgroundDelivery } from '../../personal-device/runtime.js'
import type { PersonalDeviceSettings } from '../../personal-device/settings.js'
import { patchPersonalDeviceSettings } from '../../personal-device/settings-store.js'
import { useTheme } from '../../theme/theme-provider.js'
import { TYPOGRAPHY } from '../../theme/tokens.js'

export type SensorFlag = 'location' | 'battery' | 'network' | 'wifiName' | 'appState' | 'steps' | 'barometer' | 'ambientLight' | 'freeStorage'

export interface SensorSwitchActions {
  readonly set: (flag: SensorFlag, value: boolean) => void
  readonly toggleSteps: (value: boolean) => void
  /** The phone refused Motion & Fitness when steps were turned on. */
  readonly stepsDenied: boolean
}

/** The writes behind the switches: each one is stored at once and the background delivery follows it. */
export function useSensorSwitchActions(): SensorSwitchActions {
  const [stepsDenied, setStepsDenied] = React.useState(false)

  // save-discard: a sensor switch is a live device control; it takes effect on the tap, as in Settings.
  const set = React.useCallback((flag: SensorFlag, value: boolean): void => {
    void patchPersonalDeviceSettings({ [flag]: value } satisfies Partial<PersonalDeviceSettings>).then(() => syncBackgroundDelivery())
  }, [])

  // Steps: the phone's own question comes now, from this tap, never from a background report.
  const toggleSteps = React.useCallback(
    (value: boolean): void => {
      if (!value) {
        set('steps', false)
        return
      }
      void (async () => {
        try {
          const answer = await loadSensors()?.Pedometer.requestPermissionsAsync()
          const granted = answer?.granted === true
          setStepsDenied(!granted)
          set('steps', granted)
        } catch (error: unknown) {
          log.warn('personal-device', 'motion permission request failed', { error: error instanceof Error ? error.message : String(error) })
          setStepsDenied(true)
        }
      })()
    },
    [set],
  )

  return { set, toggleSteps, stepsDenied }
}

export interface SensorSwitchesProps extends SensorSwitchActions {
  readonly settings: PersonalDeviceSettings
  readonly permissionState: LocationPermissionState
  readonly support: SensorSupport
  /**
   * Locale key of why the location switch is locked off (the setup, after a permission that was not given);
   * null or absent leaves it free.
   */
  readonly locationLockKey?: string | null
  /** Drawn between the two groups (the Sensors screen's permission notice). */
  readonly afterDefault?: React.ReactNode
}

export function SensorSwitches({ settings, permissionState, support, set, toggleSteps, stepsDenied, locationLockKey = null, afterDefault }: SensorSwitchesProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const locationLocked = locationLockKey !== null
  const canWifi = settings.location && canReadLocation(permissionState)

  return (
    <>
      <Section title={t('v2.personalDevice.sensors.defaultTitle')}>
        <ToggleRow
          icon={MapPin}
          label={t('v2.personalDevice.rowLocation')}
          description={locationLockKey !== null ? t(locationLockKey) : t('v2.personalDevice.rowLocationDesc')}
          descriptionTestID="sensor-location-desc"
          value={settings.location && !locationLocked}
          disabled={locationLocked}
          onValueChange={(v) => set('location', v)}
          switchTestID="sensor-location"
        />
        <ToggleRow icon={Battery} label={t('v2.personalDevice.rowBattery')} description={t('v2.personalDevice.sensors.batteryDesc')} value={settings.battery} onValueChange={(v) => set('battery', v)} switchTestID="sensor-battery" />
        <ToggleRow icon={Wifi} label={t('v2.personalDevice.rowNetwork')} description={t('v2.personalDevice.sensors.networkDesc')} value={settings.network} onValueChange={(v) => set('network', v)} switchTestID="sensor-network" />
        {support.wifiName ? (
          <ToggleRow
            icon={Wifi}
            label={t('v2.personalDevice.sensors.wifiName')}
            description={canWifi ? t('v2.personalDevice.sensors.wifiNameDesc') : t('v2.personalDevice.sensors.wifiNameNeedsLocation')}
            value={settings.wifiName && settings.network && canWifi}
            disabled={!settings.network || !canWifi}
            onValueChange={(v) => set('wifiName', v)}
            switchTestID="sensor-wifi-name"
          />
        ) : null}
        <ToggleRow icon={Activity} label={t('v2.personalDevice.sensors.appState')} description={t('v2.personalDevice.sensors.appStateDesc')} value={settings.appState} onValueChange={(v) => set('appState', v)} switchTestID="sensor-app-state" last />
      </Section>

      {afterDefault}

      {support.steps || support.barometer || support.ambientLight || support.freeStorage ? (
        <Section title={t('v2.personalDevice.sensors.optionalTitle')}>
          {support.steps ? (
            <ToggleRow icon={Footprints} label={t('v2.personalDevice.sensors.steps')} description={t('v2.personalDevice.sensors.stepsDesc')} value={settings.steps} onValueChange={toggleSteps} switchTestID="sensor-steps" />
          ) : null}
          {support.barometer ? (
            <ToggleRow icon={Gauge} label={t('v2.personalDevice.sensors.barometer')} description={t('v2.personalDevice.sensors.barometerDesc')} value={settings.barometer} onValueChange={(v) => set('barometer', v)} switchTestID="sensor-barometer" />
          ) : null}
          {support.ambientLight ? (
            <ToggleRow icon={Sun} label={t('v2.personalDevice.sensors.ambientLight')} description={t('v2.personalDevice.sensors.ambientLightDesc')} value={settings.ambientLight} onValueChange={(v) => set('ambientLight', v)} switchTestID="sensor-ambient-light" />
          ) : null}
          {support.freeStorage ? (
            <ToggleRow icon={HardDrive} label={t('v2.personalDevice.sensors.freeStorage')} description={t('v2.personalDevice.sensors.freeStorageDesc')} value={settings.freeStorage} onValueChange={(v) => set('freeStorage', v)} switchTestID="sensor-free-storage" last />
          ) : null}
        </Section>
      ) : null}

      {stepsDenied ? (
        <Text testID="sensor-steps-denied" style={{ color: colors.warning, fontSize: TYPOGRAPHY.size.md, lineHeight: 20 }}>
          {`${t('v2.personalDevice.sensors.stepsDeniedTitle')}. ${t('v2.personalDevice.sensors.stepsDeniedBody')}`}
        </Text>
      ) : null}
    </>
  )
}
