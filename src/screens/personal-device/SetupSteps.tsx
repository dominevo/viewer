/**
 * What the two steps of the first-run setup draw (planning#1098). No data access here: the screen owns the
 * registration, the permission requests and the writes, and hands these the state.
 *
 * The rule of this file: nothing that cannot be pressed looks pressable. An explanation is text; a request that
 * is still open carries a button; a request that was granted carries a check and its result, and no button.
 */
import React from 'react'
import { Text, TextInput, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { ScreenHeader } from '../../components/ScreenHeader.js'
import { Button } from '../../components/ui/Button.js'
import { KeyboardAwareScrollView } from '../../components/ui/KeyboardInset.js'
import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { Bell, Check, MapPin, ShieldCheck, Smartphone, type LucideIcon } from '../../lib/icons.js'
import type { OwnDevice } from '../../personal-device/hub-calls.js'
import { SETUP_STEP_COUNT, type PermissionRequestView, type SetupStep } from '../../personal-device/setup-flow.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SCREEN_GUTTER, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { SensorSwitches, type SensorSwitchesProps } from './SensorSwitches.js'

export interface SetupLayoutProps {
  readonly step: SetupStep
  /** The header's Back: leaves the setup without finishing it. */
  readonly onBack: () => void
  readonly children: React.ReactNode
}

/** The frame both steps share: the header with its way out, the scroll, and which step this is. */
export function SetupLayout({ step, onBack, children }: SetupLayoutProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }} testID="personal-device-setup">
      <ScreenHeader title={t('v2.personalDevice.setup.title')} onBack={onBack} />
      <KeyboardAwareScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING.xl, paddingBottom: SPACING['3xl'], gap: SPACING['2xl'] }}
      >
        <Text testID="personal-device-setup-step" style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.sm }}>
          {t('v2.personalDevice.setup.step', { n: step, total: SETUP_STEP_COUNT })}
        </Text>
        {children}
      </KeyboardAwareScrollView>
    </View>
  )
}

function StepHeading({ title, intro }: { readonly title: string; readonly intro: string }): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={{ gap: SPACING.md }}>
      <Text style={{ color: colors.foreground, fontSize: TYPOGRAPHY.size.lg, fontWeight: '600' }}>{title}</Text>
      <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.lg, lineHeight: 22 }}>{intro}</Text>
    </View>
  )
}

function OnlyYourHub(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <View style={{ flexDirection: 'row', gap: SPACING.md }}>
      <ShieldCheck size={16} color={colors.foregroundSubtle} />
      <Text style={{ flex: 1, color: colors.foregroundSubtle, fontSize: TYPOGRAPHY.size.sm, lineHeight: 18 }}>{t('v2.personalDevice.setup.onlyYourHub')}</Text>
    </View>
  )
}

/** The granted mark: a check and the result, in the success colour. Not a control. */
function GrantedResult({ label, testID }: { readonly label: string; readonly testID: string }): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm }}>
      <Check size={18} color={colors.success} />
      <Text style={{ color: colors.success, fontSize: TYPOGRAPHY.size.md, fontWeight: '600' }}>{label}</Text>
    </View>
  )
}

interface PermissionRequestRowProps {
  readonly id: 'location' | 'notifications'
  readonly icon: LucideIcon
  readonly label: string
  readonly view: PermissionRequestView
  readonly busy: boolean
  readonly onRequest: () => void
  readonly onOpenSettings: () => void
  readonly last: boolean
}

function PermissionRequestRow({ id, icon, label, view, busy, onRequest, onOpenSettings, last }: PermissionRequestRowProps): React.JSX.Element {
  const { t } = useTranslation()
  const right =
    view.resultKey !== null ? (
      <GrantedResult label={t(view.resultKey)} testID={`personal-device-${id}-granted`} />
    ) : view.action === 'open-settings' ? (
      <Button kind="secondary" size="md" label={t('v2.personalDevice.setup.phoneSettings')} onPress={onOpenSettings} testID={`personal-device-${id}-settings`} />
    ) : (
      <Button kind="primary" size="md" label={t('v2.personalDevice.setup.allow')} onPress={onRequest} busy={busy} testID={`personal-device-ask-${id}`} />
    )
  return <Row icon={icon} label={label} description={t(view.descriptionKey)} right={right} last={last} />
}

export interface SetupPermissionsStepProps {
  readonly name: string
  readonly onNameChange: (name: string) => void
  /** The device this phone took over on this screen; the name is then settled and not asked. */
  readonly adoptedName: string | null
  /** Null where the phone has nothing to ask (the row is not drawn). */
  readonly location: PermissionRequestView | null
  readonly notifications: PermissionRequestView | null
  /** Which request is waiting for the phone's answer. */
  readonly asking: 'location' | 'notifications' | null
  readonly onAskLocation: () => void
  readonly onAskNotifications: () => void
  readonly onOpenSettings: () => void
  /** The user's other devices at this hub, offered for take-over after a reinstall. */
  readonly others: readonly OwnDevice[]
  readonly describeOther: (device: OwnDevice) => string
  readonly onAdopt: (device: OwnDevice) => void
  readonly error: string | null
  readonly busy: boolean
  readonly canContinue: boolean
  readonly onContinue: () => void
  readonly onPostpone: () => void
}

export function SetupPermissionsStep(props: SetupPermissionsStepProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { location, notifications, adoptedName, others } = props

  return (
    <>
      <StepHeading title={t('v2.personalDevice.setup.step1Title')} intro={t('v2.personalDevice.setup.step1Intro')} />

      {adoptedName !== null ? (
        <Section>
          <Row icon={Smartphone} label={adoptedName} right={<GrantedResult label={t('v2.personalDevice.setup.resultAdopted')} testID="personal-device-adopted" />} last />
        </Section>
      ) : (
        <View style={{ gap: SPACING.sm }}>
          <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.sm }}>{t('v2.personalDevice.setup.nameLabel')}</Text>
          <TextInput
            testID="personal-device-name"
            value={props.name}
            onChangeText={props.onNameChange}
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
          <Text style={{ color: colors.foregroundSubtle, fontSize: TYPOGRAPHY.size.sm, lineHeight: 18 }}>{t('v2.personalDevice.setup.nameHint')}</Text>
        </View>
      )}

      {location !== null || notifications !== null ? (
        <Section title={t('v2.personalDevice.setup.permissionsTitle')}>
          {location !== null ? (
            <PermissionRequestRow
              id="location"
              icon={MapPin}
              label={t('v2.personalDevice.rowLocation')}
              view={location}
              busy={props.asking === 'location'}
              onRequest={props.onAskLocation}
              onOpenSettings={props.onOpenSettings}
              last={notifications === null}
            />
          ) : null}
          {notifications !== null ? (
            <PermissionRequestRow
              id="notifications"
              icon={Bell}
              label={t('v2.notifications.rowLabel')}
              view={notifications}
              busy={props.asking === 'notifications'}
              onRequest={props.onAskNotifications}
              onOpenSettings={props.onOpenSettings}
              last
            />
          ) : null}
        </Section>
      ) : null}

      {/* Only while the phone would still ask: after a grant or a final refusal there is no question to explain. */}
      {location !== null && location.action === 'request' ? (
        <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.md, lineHeight: 20 }}>{t('v2.personalDevice.setup.locationChoices')}</Text>
      ) : null}

      <OnlyYourHub />

      {props.error !== null ? (
        <Text testID="personal-device-setup-error" style={{ color: colors.danger, fontSize: TYPOGRAPHY.size.md }}>
          {props.error}
        </Text>
      ) : null}

      <View style={{ gap: SPACING.md }}>
        <Button testID="personal-device-continue" size="lg" label={t('v2.personalDevice.setup.continue')} onPress={props.onContinue} busy={props.busy} disabled={!props.canContinue} />
        <Button testID="personal-device-postpone" size="lg" kind="secondary" label={t('v2.personalDevice.setup.notNow')} onPress={props.onPostpone} />
      </View>

      {adoptedName === null && others.length > 0 ? (
        <View style={{ gap: SPACING.md }}>
          <Section title={t('v2.personalDevice.setup.adoptTitle')}>
            {others.map((device, index) => (
              <Row key={device.deviceId} icon={Smartphone} label={device.name} value={props.describeOther(device)} onPress={() => props.onAdopt(device)} last={index === others.length - 1} />
            ))}
          </Section>
          <Text style={{ color: colors.foregroundSubtle, fontSize: TYPOGRAPHY.size.sm, lineHeight: 18 }}>{t('v2.personalDevice.setup.adoptIntro')}</Text>
        </View>
      ) : null}
    </>
  )
}

export interface SetupSendStepProps {
  readonly switches: SensorSwitchesProps
  readonly onFinish: () => void
  readonly onBack: () => void
}

export function SetupSendStep({ switches, onFinish, onBack }: SetupSendStepProps): React.JSX.Element {
  const { t } = useTranslation()
  return (
    <>
      <StepHeading title={t('v2.personalDevice.setup.step2Title')} intro={t('v2.personalDevice.setup.step2Intro')} />
      <SensorSwitches {...switches} />
      <OnlyYourHub />
      <View style={{ gap: SPACING.md }}>
        <Button testID="personal-device-finish" size="lg" label={t('v2.personalDevice.setup.finish')} onPress={onFinish} />
        <Button testID="personal-device-setup-back" size="lg" kind="secondary" label={t('v2.personalDevice.setup.back')} onPress={onBack} />
      </View>
    </>
  )
}
