/**
 * Sensors (`/personal-device-sensors`): what this phone tells the hub besides its position, one switch per reading.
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
import { Smartphone } from '../../lib/icons.js'
import { sensorSupport } from '../../personal-device/native.js'
import { createPersonalDeviceIdentity } from '../../notifications/registration/device-identity.js'
import { useLocationPermission, usePersonalDevice } from '../../personal-device/use-personal-device.js'
import { sendPosition } from '../../personal-device/use-position-consent.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SCREEN_GUTTER, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { PermissionNotice } from './PermissionNotice.js'
import { SensorSwitches, useSensorSwitchActions } from './SensorSwitches.js'

export function SensorsScreen(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { settings } = usePersonalDevice()
  const permission = useLocationPermission()
  const actions = useSensorSwitchActions()
  const describe = createPersonalDeviceIdentity().describe()

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }} testID="personal-device-sensors">
      <ScreenHeader title={t('v2.personalDevice.sensors.title')} />
      <KeyboardAwareScrollView
        contentContainerStyle={{ paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING.xl, paddingBottom: SPACING['3xl'], gap: SPACING['2xl'] }}
      >
        <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.lg, lineHeight: 22 }}>{t('v2.personalDevice.sensors.intro')}</Text>

        <SensorSwitches
          {...actions}
          settings={settings}
          permissionState={permission.state}
          support={sensorSupport()}
          afterDefault={
            settings.location ? (
              <PermissionNotice state={permission.state} canAskAgain={permission.snapshot?.canAskAgain ?? true} onRequest={() => sendPosition(permission.request)} />
            ) : null
          }
        />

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
