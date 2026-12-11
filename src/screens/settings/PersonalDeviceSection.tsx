/**
 * Settings → This device · <hub>: what this phone tells the hub it is signed in to (planning#946).
 *
 * One section per hub (the settings are the hub's own): the master switch, the three default readings, how often to
 * report, a one-hour pause, the Sensors screen, the notifications row and removal. A switch writes at once, like
 * every viewer setting; the first time it is turned on the first-run flow explains and registers.
 */
import React, { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useConfirm } from '../../components/ui/confirm.js'
import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { SelectRow } from '../../components/ui/SelectRow.js'
import { ToggleRow } from '../../components/ui/ToggleRow.js'
import { useServer } from '../../app/ServerProvider.js'
import { serverLabelOf } from '../../connection/server-name.js'
import { useDateLocale } from '../../lib/date-locale.js'
import { Activity, Battery, MapPin, Pause, Smartphone, Trash2, Wifi, Bell } from '../../lib/icons.js'
import { log } from '../../lib/logger.js'
import { notificationsSupported } from '../../notifications/native-support.js'
import { NOTIFICATIONS_PERMISSION_ROUTE, NotificationsToggleRow } from './NotificationsSection.js'
import { pauseUntil } from '../../personal-device/cadence.js'
import { removeThisDevice } from '../../personal-device/registration.js'
import { registrationDeps, reportNow, syncBackgroundDelivery } from '../../personal-device/runtime.js'
import { FIXED_CADENCES_MIN, isCadence, type ReportCadence } from '../../personal-device/settings.js'
import { patchPersonalDeviceSettings } from '../../personal-device/settings-store.js'
import { agoLabel, deviceStatus, enabledSensorCount } from '../../personal-device/status.js'
import { useLocationPermission, usePersonalDevice } from '../../personal-device/use-personal-device.js'
import { useNotificationsStore } from '../../notifications/notifications-store.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { BackgroundLocationRow } from '../personal-device/BackgroundLocationRow.js'
import { PermissionNotice } from '../personal-device/PermissionNotice.js'

export const PERSONAL_DEVICE_SETUP_ROUTE = '/personal-device-setup'
export const PERSONAL_DEVICE_SENSORS_ROUTE = '/personal-device-sensors'

const CADENCE_KEYS: readonly ReportCadence[] = ['move', ...FIXED_CADENCES_MIN]

function cadenceKey(cadence: ReportCadence): string {
  return `v2.personalDevice.cadence_${cadence}`
}

export interface PersonalDeviceSectionProps {
  /**
   * The notification switch and its "manage" row, drawn inside this section (default). The server page draws them as
   * a group of their own (`NotificationsSection`) and passes `false`.
   */
  readonly notifications?: boolean
}

export function PersonalDeviceSection({ notifications = true }: PersonalDeviceSectionProps = {}): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const router = useRouter()
  const confirm = useConfirm()
  const locale = useDateLocale()
  const { server } = useServer()
  const { settings, loaded } = usePersonalDevice()
  const permission = useLocationPermission()
  const disableNotifications = useNotificationsStore((s) => s.disable)
  const [now, setNow] = useState(() => Date.now())
  const [removing, setRemoving] = useState(false)

  // The status line counts from now: refreshed when the settings change and once a minute.
  useEffect(() => {
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [settings])

  const hub = server === null ? '' : serverLabelOf(server)
  const status = deviceStatus(settings, now)
  const statusText =
    status.kind === 'off'
      ? t('v2.personalDevice.statusOff')
      : status.kind === 'paused'
        ? t('v2.personalDevice.statusPaused', { time: new Date(status.until).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) })
        : status.kind === 'never'
          ? t('v2.personalDevice.statusNeverReported')
          : t('v2.personalDevice.statusLast', { when: agoLabel(status.at, now, locale) })

  const apply = (patch: Parameters<typeof patchPersonalDeviceSettings>[0]): void => {
    void patchPersonalDeviceSettings(patch).then(() => syncBackgroundDelivery())
  }

  const toggleMaster = (next: boolean): void => {
    if (next && (settings.deviceId === null || !settings.setupDone)) {
      router.push(PERSONAL_DEVICE_SETUP_ROUTE)
      return
    }
    apply({ enabled: next })
    if (next) void reportNow('setup')
  }

  const togglePause = (): void => {
    apply({ pausedUntil: status.kind === 'paused' ? null : pauseUntil(Date.now()) })
  }

  const remove = (): void => {
    void (async () => {
      const deviceId = settings.deviceId
      if (deviceId === null) return
      const name = settings.deviceName !== '' ? settings.deviceName : t('v2.personalDevice.rowMaster')
      const ok = await confirm({
        title: t('v2.personalDevice.removeTitle'),
        message: t('v2.personalDevice.removeBody', { name }),
        confirmLabel: t('v2.personalDevice.removeConfirm'),
        destructive: true,
      })
      if (!ok) return
      const deps = registrationDeps()
      setRemoving(true)
      try {
        if (deps === null) {
          log.warn('personal-device', 'remove: no hub connection')
          return
        }
        const result = await removeThisDevice(deps, deviceId)
        if (result.kind !== 'removed') {
          log.warn('personal-device', 'remove refused', { reason: result.kind === 'failed' ? result.reason : 'unexpected' })
          return
        }
        // A removed device must not come back through the push path: notifications go off with it.
        await disableNotifications()
        await patchPersonalDeviceSettings({ enabled: false, deviceId: null, deviceName: '', setupDone: true, lastAcceptedAt: null, lastAttemptAt: null, pausedUntil: null })
        await syncBackgroundDelivery()
      } finally {
        setRemoving(false)
      }
    })()
  }

  return (
    <View style={{ gap: SPACING.lg }}>
      <Section title={t('v2.personalDevice.section', { hub })} testID="personal-device-section">
        <ToggleRow
          icon={Smartphone}
          label={t('v2.personalDevice.rowMaster')}
          description={loaded ? statusText : undefined}
          value={settings.enabled && settings.deviceId !== null}
          onValueChange={toggleMaster}
          switchTestID="personal-device-master"
          last={!settings.enabled && !(notifications && notificationsSupported())}
          disabled={!loaded}
        />
        {settings.enabled && settings.deviceId !== null ? (
          <>
            <ToggleRow icon={MapPin} label={t('v2.personalDevice.rowLocation')} description={t('v2.personalDevice.rowLocationDesc')} value={settings.location} onValueChange={(v) => apply({ location: v })} switchTestID="personal-device-location" />
            {settings.location ? <BackgroundLocationRow choice={settings.backgroundLocation} permission={permission} /> : null}
            <ToggleRow icon={Battery} label={t('v2.personalDevice.rowBattery')} description={t('v2.personalDevice.rowBatteryDesc')} value={settings.battery} onValueChange={(v) => apply({ battery: v })} switchTestID="personal-device-battery" />
            <ToggleRow icon={Wifi} label={t('v2.personalDevice.rowNetwork')} description={t('v2.personalDevice.rowNetworkDesc')} value={settings.network} onValueChange={(v) => apply({ network: v })} switchTestID="personal-device-network" />
            <SelectRow
              icon={Activity}
              label={t('v2.personalDevice.rowCadence')}
              options={CADENCE_KEYS.map((value) => ({ value, label: t(cadenceKey(value)) }))}
              value={settings.cadence}
              onChange={(value) => {
                if (isCadence(value)) apply({ cadence: value })
              }}
            />
            <Row
              icon={Pause}
              label={status.kind === 'paused' ? t('v2.personalDevice.resume') : t('v2.personalDevice.pause')}
              onPress={togglePause}
            />
            <Row
              icon={Activity}
              label={t('v2.personalDevice.rowSensors')}
              value={t('v2.personalDevice.sensorsCount', { count: enabledSensorCount(settings) })}
              onPress={() => router.push(PERSONAL_DEVICE_SENSORS_ROUTE)}
            />
          </>
        ) : null}
        {notifications && notificationsSupported() ? (
          <>
            <NotificationsToggleRow />
            <Row icon={Bell} label={t('v2.personalDevice.rowNotificationsManage')} onPress={() => router.push(NOTIFICATIONS_PERMISSION_ROUTE)} last={!(settings.enabled && settings.deviceId !== null)} />
          </>
        ) : null}
        {settings.enabled && settings.deviceId !== null ? (
          <Row icon={Trash2} label={t('v2.personalDevice.remove')} onPress={removing ? undefined : remove} danger last />
        ) : null}
      </Section>
      {settings.enabled && settings.location ? (
        <PermissionNotice state={permission.state} canAskAgain={permission.snapshot?.canAskAgain ?? true} wantsAlways={settings.backgroundLocation === true} onRequest={() => void permission.request(false)} />
      ) : null}
      {settings.enabled ? <Text style={{ color: colors.foregroundSubtle, fontSize: TYPOGRAPHY.size.sm, lineHeight: 18 }}>{t('v2.personalDevice.setup.onlyYourHub')}</Text> : null}
    </View>
  )
}
