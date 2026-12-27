/**
 * First run of personal-device reporting, two steps (planning#946, planning#1098): the phone's permissions, then
 * what is sent. Shown once after sign-in on a native build; reachable again from Settings → This device.
 *
 * Nothing leaves the phone until step 1's Continue, which registers it under the name shown. The phone's own
 * questions (location, notifications) come only from the Allow button of their row. What each step draws is in
 * `SetupSteps.tsx`; what each row shows is decided by `personal-device/setup-flow.ts`.
 */
import React from 'react'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useConfirm } from '../../components/ui/confirm.js'
import { defaultDeviceName } from '../../device-cert/runtime.js'
import { useAppForeground } from '../../hooks/use-screen-active.js'
import { useDateLocale } from '../../lib/date-locale.js'
import { log } from '../../lib/logger.js'
import { notificationsSupported } from '../../notifications/native-support.js'
import { useNotificationsStore } from '../../notifications/notifications-store.js'
import { syncPushRegistration } from '../../notifications/registration/runtime.js'
import type { OwnDevice } from '../../personal-device/hub-calls.js'
import { openPhoneSettings } from '../../personal-device/location-permission.js'
import { canReadLocation } from '../../personal-device/permission-state.js'
import { sensorSupport } from '../../personal-device/native.js'
import { adoptOwnDevice, listOwnDevices, registerThisDevice } from '../../personal-device/registration.js'
import { registrationDeps, reportNow, syncBackgroundDelivery } from '../../personal-device/runtime.js'
import { patchPersonalDeviceSettings, sameRegistrationHolder } from '../../personal-device/settings-store.js'
import { locationRequestView, notificationsRequestView, type SetupStep } from '../../personal-device/setup-flow.js'
import { agoLabel } from '../../personal-device/status.js'
import { useLocationPermission, usePersonalDevice } from '../../personal-device/use-personal-device.js'
import { useSensorSwitchActions } from './SensorSwitches.js'
import { SetupLayout, SetupPermissionsStep, SetupSendStep } from './SetupSteps.js'

type Asking = 'location' | 'notifications' | null

export function PersonalDeviceSetupScreen(): React.JSX.Element {
  const { t } = useTranslation()
  const router = useRouter()
  const confirm = useConfirm()
  const locale = useDateLocale()
  const foreground = useAppForeground()
  const { loaded, settings } = usePersonalDevice()
  const permission = useLocationPermission()
  const notificationPermission = useNotificationsStore((s) => s.permission)
  const notificationsEnabled = useNotificationsStore((s) => s.enabled)
  const refreshNotifications = useNotificationsStore((s) => s.refresh)
  const enableNotifications = useNotificationsStore((s) => s.enable)
  const switchActions = useSensorSwitchActions()
  const [step, setStep] = React.useState<SetupStep>(1)
  const [name, setName] = React.useState<string>(() => defaultDeviceName())
  const [adoptedName, setAdoptedName] = React.useState<string | null>(null)
  const [asking, setAsking] = React.useState<Asking>(null)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [others, setOthers] = React.useState<readonly OwnDevice[]>([])
  const registeredAs = React.useRef<string | null>(null)
  // Read by Continue instead of `adoptedName`: a press may still run the handler of the render before.
  const adopted = React.useRef(false)
  const started = React.useRef(false)
  const deps = registrationDeps()
  const withNotifications = notificationsSupported()

  // After a reinstall the user's own devices are offered; a fresh install lists nothing.
  React.useEffect(() => {
    const current = registrationDeps()
    if (current === null) return
    void listOwnDevices(current).then((answer) => {
      if (answer.kind === 'devices') setOthers(answer.devices)
      else log.info('personal-device', 'own devices could not be listed', { reason: answer.reason })
    })
  }, [])

  // Back from the phone's Settings with the notification permission changed: re-read it, and the hub follows.
  React.useEffect(() => {
    if (foreground && withNotifications) void refreshNotifications().then(() => syncPushRegistration())
  }, [foreground, withNotifications, refreshNotifications])

  // Postpone: leave without `setupDone`, so the setup is offered again at the next sign-in or launch.
  // The route is no app's page, so the toolbar draws no Back of its own: this is the way out.
  const postpone = (): void => {
    if (router.canGoBack()) router.back()
    else router.replace('/')
  }

  const finish = async (): Promise<void> => {
    await patchPersonalDeviceSettings({ setupDone: true })
    router.back()
  }

  const failure = (key: string, reason: string): string => t(key, { reason: t(`v2.notifications.regReason_${reason}`, { defaultValue: reason }) })

  const askLocation = async (): Promise<void> => {
    if (asking !== null) return
    setAsking('location')
    try {
      const stillTheirs = sameRegistrationHolder()
      const state = await permission.request()
      // Allowing it here is a yes of its own, also for a person who had turned the position off in this app.
      if (canReadLocation(state) && !settings.location && stillTheirs()) await patchPersonalDeviceSettings({ location: true, locationAsked: true })
    } finally {
      setAsking(null)
    }
  }

  const askNotifications = async (): Promise<void> => {
    if (asking !== null) return
    setAsking('notifications')
    setError(null)
    try {
      const outcome = await enableNotifications()
      if (outcome === 'failed') setError(t('v2.notifications.failed'))
    } finally {
      setAsking(null)
    }
  }

  // The person signed out (or changed hub) while the hub was answering: the answer is not the next one's to store.
  const dropped = (): void => log.info('personal-device', 'setup answer dropped: the person signed out meanwhile')

  const adopt = async (device: OwnDevice): Promise<void> => {
    if (deps === null || busy) return
    const stillTheirs = sameRegistrationHolder()
    const ok = await confirm({
      title: t('v2.personalDevice.setup.adoptConfirmTitle', { name: device.name }),
      message: t('v2.personalDevice.setup.adoptConfirmBody', { name: device.name }),
      confirmLabel: t('v2.personalDevice.setup.adoptConfirm'),
    })
    if (!ok) return
    setBusy(true)
    setError(null)
    try {
      const outcome = await adoptOwnDevice(deps, device.deviceId)
      if (!stillTheirs()) return dropped()
      if (outcome.kind === 'failed') {
        setError(failure('v2.personalDevice.setup.adoptFailed', outcome.reason))
        return
      }
      await patchPersonalDeviceSettings({ enabled: true, deviceId: outcome.deviceId, deviceName: device.name })
      adopted.current = true
      setAdoptedName(device.name)
    } finally {
      setBusy(false)
    }
  }

  // Leaving step 1: register (unless a device was taken over), then report where the phone is, if it may. Nothing about
  // the position is stored here: the phone's permission decides, now and later. Coming back repeats neither.
  const continueToSend = async (): Promise<void> => {
    // Not before the phone's first answer: an unread permission looks like "no location".
    if (busy || !permission.read) return
    setBusy(true)
    setError(null)
    const stillTheirs = sameRegistrationHolder()
    try {
      const wanted = name.trim()
      // Intended: a name changed after coming back registers again under the new name (the hub renames the same record).
      if (!adopted.current && registeredAs.current !== wanted) {
        if (deps === null) return
        const outcome = await registerThisDevice(deps, name)
        if (!stillTheirs()) return dropped()
        if (outcome.kind === 'failed') {
          setError(failure('v2.personalDevice.setup.registerFailed', outcome.reason))
          return
        }
        await patchPersonalDeviceSettings({ enabled: true, deviceId: outcome.deviceId, deviceName: wanted })
        registeredAs.current = wanted
        if (!stillTheirs()) return dropped()
      }
      if (!started.current && settings.location && canReadLocation(permission.state)) {
        started.current = true
        await syncBackgroundDelivery()
        void reportNow('setup')
      }
      setStep(2)
    } finally {
      setBusy(false)
    }
  }

  const describeOther = (device: OwnDevice): string =>
    device.lastReportAt ? t('v2.personalDevice.setup.adoptLast', { when: agoLabel(device.lastReportAt, Date.now(), locale) }) : t('v2.personalDevice.setup.adoptNever')

  return (
    <SetupLayout step={step} onBack={postpone}>
      {step === 1 ? (
        <SetupPermissionsStep
          name={name}
          onNameChange={setName}
          adoptedName={adoptedName}
          location={locationRequestView(permission.state, permission.snapshot?.canAskAgain ?? false, settings.location)}
          notifications={withNotifications ? notificationsRequestView(notificationPermission, notificationsEnabled) : null}
          asking={asking}
          onAskLocation={() => void askLocation()}
          onAskNotifications={() => void askNotifications()}
          onOpenSettings={openPhoneSettings}
          others={others}
          describeOther={describeOther}
          onAdopt={(device) => void adopt(device)}
          error={error}
          busy={busy}
          canContinue={loaded && permission.read && (adoptedName !== null || (deps !== null && name.trim().length > 0))}
          onContinue={() => void continueToSend()}
          onPostpone={postpone}
        />
      ) : (
        <SetupSendStep
          switches={{
            ...switchActions,
            settings,
            permissionState: permission.state,
            support: sensorSupport(),
          }}
          onFinish={() => void finish()}
          onBack={() => setStep(1)}
        />
      )}
    </SetupLayout>
  )
}
