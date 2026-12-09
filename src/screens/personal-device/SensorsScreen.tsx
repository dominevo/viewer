/**
 * Sensors (`/personal-device-sensors`): exactly what this phone tells the hub, one switch per reading.
 *
 * Three groups, as approved: on by default, optional and off by default, and what is always sent. A row whose
 * reading cannot exist on this phone or binary is not drawn. Everything here goes only to the hub.
 */
import React from 'react'
import { Text, View } from 'react-native'
import Constants from 'expo-constants'
import { useTranslation } from 'react-i18next'
import { ScreenHeader } from '../../components/ScreenHeader.js'
import { KeyboardAwareScrollView } from '../../components/ui/KeyboardInset.js'
import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { ToggleRow } from '../../components/ui/ToggleRow.js'
import { Activity, Battery, Footprints, Gauge, HardDrive, MapPin, Smartphone, Sun, Wifi } from '../../lib/icons.js'
import { log } from '../../lib/logger.js'
import { loadSensors, sensorSupport } from '../../personal-device/native.js'
import { createPersonalDeviceIdentity } from '../../notifications/registration/device-identity.js'
import { canReadLocation } from '../../personal-device/permission-state.js'
import type { PersonalDeviceSettings } from '../../personal-device/settings.js'
import { patchPersonalDeviceSettings } from '../../personal-device/settings-store.js'
import { syncBackgroundDelivery } from '../../personal-device/runtime.js'
import { useLocationPermission, usePersonalDevice } from '../../personal-device/use-personal-device.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SCREEN_GUTTER, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { PermissionNotice } from './PermissionNotice.js'

type Flag = 'location' | 'battery' | 'network' | 'wifiName' | 'appState' | 'steps' | 'barometer' | 'ambientLight' | 'freeStorage'

export function SensorsScreen(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { settings } = usePersonalDevice()
  const permission = useLocationPermission()
  const [stepsDenied, setStepsDenied] = React.useState(false)
  const support = sensorSupport()
  const describe = createPersonalDeviceIdentity().describe()

  const set = (flag: Flag, value: boolean): void => {
    void patchPersonalDeviceSettings({ [flag]: value } satisfies Partial<PersonalDeviceSettings>).then(() => syncBackgroundDelivery())
  }

  // Steps: the phone's own question comes now, from this tap, never from a background report.
  const toggleSteps = (value: boolean): void => {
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
  }

  const canWifi = settings.location && canReadLocation(permission.state)

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }} testID="personal-device-sensors">
      <ScreenHeader title={t('v2.personalDevice.sensors.title')} />
      <KeyboardAwareScrollView
        contentContainerStyle={{ paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING.xl, paddingBottom: SPACING['3xl'], gap: SPACING['2xl'] }}
      >
        <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.lg, lineHeight: 22 }}>{t('v2.personalDevice.sensors.intro')}</Text>

        <Section title={t('v2.personalDevice.sensors.defaultTitle')}>
          <ToggleRow icon={MapPin} label={t('v2.personalDevice.rowLocation')} description={t('v2.personalDevice.rowLocationDesc')} value={settings.location} onValueChange={(v) => set('location', v)} switchTestID="sensor-location" />
          <ToggleRow icon={Battery} label={t('v2.personalDevice.rowBattery')} description={t('v2.personalDevice.sensors.batteryDesc')} value={settings.battery} onValueChange={(v) => set('battery', v)} switchTestID="sensor-battery" />
          <ToggleRow icon={Wifi} label={t('v2.personalDevice.rowNetwork')} description={t('v2.personalDevice.sensors.networkDesc')} value={settings.network} onValueChange={(v) => set('network', v)} switchTestID="sensor-network" />
          {support.wifiName ? (
            <ToggleRow
              icon={Wifi}
              label={t('v2.personalDevice.sensors.wifiName')}
              description={canWifi ? t('v2.personalDevice.sensors.wifiNameDesc') : t('v2.personalDevice.sensors.wifiNameNeedsLocation')}
              value={settings.wifiName && settings.network}
              disabled={!settings.network || !canWifi}
              onValueChange={(v) => set('wifiName', v)}
              switchTestID="sensor-wifi-name"
            />
          ) : null}
          <ToggleRow icon={Activity} label={t('v2.personalDevice.sensors.appState')} description={t('v2.personalDevice.sensors.appStateDesc')} value={settings.appState} onValueChange={(v) => set('appState', v)} switchTestID="sensor-app-state" last />
        </Section>

        {settings.location ? (
          <PermissionNotice state={permission.state} canAskAgain={permission.snapshot?.canAskAgain ?? true} onRequest={() => void permission.request(true)} />
        ) : null}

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

        <Section title={t('v2.personalDevice.sensors.alwaysTitle')}>
          <Row
            icon={Smartphone}
            label={t('v2.personalDevice.sensors.alwaysRow')}
            value={`${describe.model} · ${describe.osName} ${describe.osVersion} · ${Constants.expoConfig?.version ?? ''}`}
            last
          />
        </Section>

        <Text style={{ color: colors.foregroundSubtle, fontSize: TYPOGRAPHY.size.sm, lineHeight: 18 }}>{t('v2.personalDevice.setup.onlyYourHub')}</Text>
      </KeyboardAwareScrollView>
    </View>
  )
}
