/**
 * First run of personal-device reporting, three steps (planning#946): register this device, location pre-prompt,
 * notifications. Shown once after sign-in on a native build; reachable again from Settings → This device.
 * Nothing leaves the phone until step 1 is confirmed; the OS location question comes only from step 2's button.
 */
import React from 'react'
import { Text, TextInput, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { ScreenHeader } from '../../components/ScreenHeader.js'
import { Button } from '../../components/ui/Button.js'
import { useConfirm } from '../../components/ui/confirm.js'
import { KeyboardAwareScrollView } from '../../components/ui/KeyboardInset.js'
import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { defaultDeviceName } from '../../device-cert/runtime.js'
import { useDateLocale } from '../../lib/date-locale.js'
import { log } from '../../lib/logger.js'
import { ShieldCheck, Smartphone } from '../../lib/icons.js'
import { adoptOwnDevice, describeThisDevice, listOwnDevices, registerThisDevice } from '../../personal-device/registration.js'
import { registrationDeps, reportNow, syncBackgroundDelivery } from '../../personal-device/runtime.js'
import { patchPersonalDeviceSettings } from '../../personal-device/settings-store.js'
import { agoLabel } from '../../personal-device/status.js'
import { useLocationPermission, usePersonalDevice } from '../../personal-device/use-personal-device.js'
import type { OwnDevice } from '../../personal-device/hub-calls.js'
import { createPersonalDeviceIdentity } from '../../notifications/registration/device-identity.js'
import { notificationsSupported } from '../../notifications/native-support.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SCREEN_GUTTER, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { NotificationsToggleRow } from '../settings/NotificationsSection.js'
import { PermissionNotice } from './PermissionNotice.js'

type Step = 1 | 2 | 3

export function PersonalDeviceSetupScreen(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const router = useRouter()
  const confirm = useConfirm()
  const locale = useDateLocale()
  const { loaded } = usePersonalDevice()
  const permission = useLocationPermission()
  const [step, setStep] = React.useState<Step>(1)
  const [name, setName] = React.useState<string>(() => defaultDeviceName())
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [others, setOthers] = React.useState<readonly OwnDevice[]>([])
  const deps = registrationDeps()
  const identity = React.useMemo(() => createPersonalDeviceIdentity(), [])

  // After a reinstall the user's own devices are offered; a fresh install lists nothing.
  React.useEffect(() => {
    const current = registrationDeps()
    if (current === null) return
    void listOwnDevices(current).then((answer) => {
      if (answer.kind === 'devices') setOthers(answer.devices)
      else log.info('personal-device', 'own devices could not be listed', { reason: answer.reason })
    })
  }, [])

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

  const afterRegistered = async (deviceId: number, chosenName: string): Promise<void> => {
    await patchPersonalDeviceSettings({ enabled: true, deviceId, deviceName: chosenName })
    setStep(2)
  }

  const register = async (): Promise<void> => {
    if (deps === null || busy || name.trim().length === 0) return
    setBusy(true)
    setError(null)
    const outcome = await registerThisDevice(deps, name)
    setBusy(false)
    if (outcome.kind === 'failed') {
      setError(t('v2.personalDevice.setup.registerFailed', { reason: t(`v2.notifications.regReason_${outcome.reason}`, { defaultValue: outcome.reason }) }))
      return
    }
    await afterRegistered(outcome.deviceId, name.trim())
  }

  const adopt = async (device: OwnDevice): Promise<void> => {
    if (deps === null || busy) return
    const ok = await confirm({
      title: t('v2.personalDevice.setup.adoptConfirmTitle', { name: device.name }),
      message: t('v2.personalDevice.setup.adoptConfirmBody', { name: device.name }),
      confirmLabel: t('v2.personalDevice.setup.adoptConfirm'),
    })
    if (!ok) return
    setBusy(true)
    setError(null)
    const outcome = await adoptOwnDevice(deps, device.deviceId)
    setBusy(false)
    if (outcome.kind === 'failed') {
      setError(t('v2.personalDevice.setup.adoptFailed', { reason: t(`v2.notifications.regReason_${outcome.reason}`, { defaultValue: outcome.reason }) }))
      return
    }
    await afterRegistered(outcome.deviceId, device.name)
  }

  const askLocation = async (): Promise<void> => {
    setBusy(true)
    await permission.request(true)
    await patchPersonalDeviceSettings({ location: true })
    await syncBackgroundDelivery()
    void reportNow('setup')
    setBusy(false)
    setStep(3)
  }

  const skipLocation = async (): Promise<void> => {
    await patchPersonalDeviceSettings({ location: false })
    setStep(3)
  }

  const facts = describeThisDevice(identity, name)

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }} testID="personal-device-setup">
      <ScreenHeader title={t('v2.personalDevice.setup.title')} onBack={postpone} />
      <KeyboardAwareScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING.xl, paddingBottom: SPACING['3xl'], gap: SPACING['2xl'] }}
      >
        <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.sm }}>{t('v2.personalDevice.setup.step', { n: step })}</Text>

        {step === 1 ? (
          <>
            <Text style={{ color: colors.foreground, fontSize: TYPOGRAPHY.size.lg, fontWeight: '600' }}>{t('v2.personalDevice.setup.step1Title')}</Text>
            <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.lg, lineHeight: 22 }}>{t('v2.personalDevice.setup.step1Intro')}</Text>
            <View style={{ gap: SPACING.sm }}>
              <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.sm }}>{t('v2.personalDevice.setup.nameLabel')}</Text>
              <TextInput
                testID="personal-device-name"
                value={name}
                onChangeText={setName}
                autoCorrect={false}
                accessibilityLabel={t('v2.personalDevice.setup.nameLabel')}
                style={{
                  color: colors.foreground,
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  borderWidth: 1,
                  borderRadius: RADIUS.lg,
                  paddingHorizontal: SPACING.xl,
                  paddingVertical: SPACING.lg,
                  fontSize: TYPOGRAPHY.size.lg,
                }}
              />
            </View>
            <Section title={t('v2.personalDevice.setup.willSend')}>
              <Row icon={Smartphone} label={t('v2.personalDevice.setup.factKind')} value={t('v2.personalDevice.setup.kindAuto', { kind: t(`v2.personalDevice.setup.kind_${facts.kind}`) })} />
              <Row label={t('v2.personalDevice.setup.factModel')} value={facts.model} />
              <Row label={t('v2.personalDevice.setup.factSystem')} value={`${facts.osName} ${facts.osVersion}`} />
              <Row label={t('v2.personalDevice.setup.factApp')} value={facts.appVersion} last />
            </Section>
            <Row icon={ShieldCheck} label={t('v2.personalDevice.setup.onlyYourHub')} />
            {error !== null ? <Text testID="personal-device-setup-error" style={{ color: colors.danger, fontSize: TYPOGRAPHY.size.md }}>{error}</Text> : null}
            <Button testID="personal-device-register" label={t('v2.personalDevice.setup.register')} onPress={() => void register()} busy={busy} disabled={deps === null || name.trim().length === 0 || !loaded} />
            <Button testID="personal-device-postpone" kind="secondary" label={t('v2.personalDevice.setup.notNow')} onPress={postpone} />
            {others.length > 0 ? (
              <Section title={t('v2.personalDevice.setup.adoptTitle')}>
                {others.map((device, index) => (
                  <Row
                    key={device.deviceId}
                    icon={Smartphone}
                    label={device.name}
                    value={device.lastReportAt ? t('v2.personalDevice.setup.adoptLast', { when: agoLabel(device.lastReportAt, Date.now(), locale) }) : t('v2.personalDevice.setup.adoptNever')}
                    onPress={() => void adopt(device)}
                    last={index === others.length - 1}
                  />
                ))}
              </Section>
            ) : null}
            {others.length > 0 ? <Text style={{ color: colors.foregroundSubtle, fontSize: TYPOGRAPHY.size.sm }}>{t('v2.personalDevice.setup.adoptIntro')}</Text> : null}
          </>
        ) : null}

        {step === 2 ? (
          <>
            <Text style={{ color: colors.foreground, fontSize: TYPOGRAPHY.size.lg, fontWeight: '600' }}>{t('v2.personalDevice.setup.step2Title')}</Text>
            <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.lg, lineHeight: 22 }}>{t('v2.personalDevice.setup.step2Intro')}</Text>
            {(['Always', 'WhileUsing', 'Deny'] as const).map((choice) => (
              <View key={choice} style={{ backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: RADIUS.lg, padding: SPACING.xl, gap: SPACING.xs }}>
                <Text style={{ color: colors.foreground, fontSize: TYPOGRAPHY.size.lg, fontWeight: '600' }}>{t(`v2.personalDevice.setup.choice${choice}`)}</Text>
                <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.md, lineHeight: 20 }}>{t(`v2.personalDevice.setup.choice${choice}Body`)}</Text>
              </View>
            ))}
            <Text style={{ color: colors.foregroundSubtle, fontSize: TYPOGRAPHY.size.sm }}>{t('v2.personalDevice.setup.step2Note')}</Text>
            {permission.state === 'refused' || permission.state === 'services-off' ? (
              <PermissionNotice state={permission.state} canAskAgain={permission.snapshot?.canAskAgain ?? false} onRequest={() => void askLocation()} />
            ) : null}
            <Button testID="personal-device-ask-location" label={t('v2.personalDevice.setup.askLocation')} onPress={() => void askLocation()} busy={busy} />
            <Button kind="secondary" label={t('v2.personalDevice.setup.notNow')} onPress={() => void skipLocation()} />
          </>
        ) : null}

        {step === 3 ? (
          <>
            <Text style={{ color: colors.foreground, fontSize: TYPOGRAPHY.size.lg, fontWeight: '600' }}>{t('v2.personalDevice.setup.step3Title')}</Text>
            <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.lg, lineHeight: 22 }}>{t('v2.personalDevice.setup.step3Intro')}</Text>
            {notificationsSupported() ? (
              <Section>
                <NotificationsToggleRow last />
              </Section>
            ) : null}
            <Button testID="personal-device-finish" label={t('v2.personalDevice.setup.finish')} onPress={() => void finish()} />
          </>
        ) : null}
      </KeyboardAwareScrollView>
    </View>
  )
}
