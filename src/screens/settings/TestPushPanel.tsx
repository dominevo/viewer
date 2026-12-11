/**
 * The "Test notification" panel of the server page's Notifications tab (planning#1129): sends a push to THIS phone
 * through the hub, optionally with a snapshot, a gif or a clip of a picked camera, and says per kind what the hub
 * attached or why it did not.
 *
 * A one-shot action, not a setting: nothing is saved. A hub that answers no `media` field shows the status alone.
 */
import React, { useState } from 'react'
import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { DeviceValueField } from '../../components/device-value-picker/DeviceValueField.js'
import { CAMERA_REQUIRES, deviceIdsOf, pickedDevices } from '../../components/device-value-picker/picked-devices.js'
import { ChipMultiselect, type ChipOption } from '../../components/ui/ChipMultiselect.js'
import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { capMutateOrThrow } from '../../data/cap-query.js'
import { isQueryDeadlineError, withQueryDeadline } from '../../data/query-deadline.js'
import { Send } from '../../lib/icons.js'
import { log } from '../../lib/logger.js'
import { getBoundHubClient } from '../../notifications/registration/runtime.js'
import {
  KIND_LABEL_KEYS,
  TEST_PUSH_KINDS,
  TEST_PUSH_PENDING_KINDS,
  TEST_PUSH_TIMEOUT_MS,
  mediaLines,
  statusKey,
  testPushInput,
  testPushReady,
  toggleKind,
  type MediaLine,
  type TestPushKind,
} from '../../notifications/test-push.js'
import { listOwnDevices } from '../../personal-device/registration.js'
import { registrationDeps } from '../../personal-device/runtime.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../../theme/tokens.js'

type Outcome =
  | { readonly kind: 'idle' }
  | { readonly kind: 'sending' }
  | { readonly kind: 'done'; readonly statusKey: string; readonly sent: boolean; readonly lines: readonly MediaLine[] }
  | { readonly kind: 'error'; readonly key: string }

const IDLE: Outcome = { kind: 'idle' }

export function TestPushPanel(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [kinds, setKinds] = useState<readonly TestPushKind[]>([])
  const [cameraDeviceId, setCameraDeviceId] = useState<number | null>(null)
  const [outcome, setOutcome] = useState<Outcome>(IDLE)

  const draft = { kinds, cameraDeviceId }
  const sending = outcome.kind === 'sending'
  const ready = testPushReady(draft)
  const options: readonly ChipOption<TestPushKind>[] = TEST_PUSH_KINDS.map((kind) => ({
    value: kind,
    label: t(KIND_LABEL_KEYS[kind]),
    disabled: TEST_PUSH_PENDING_KINDS.includes(kind),
  }))

  const send = async (): Promise<void> => {
    const client = getBoundHubClient()
    const deps = registrationDeps()
    if (client === null || deps === null) return setOutcome({ kind: 'error', key: 'v2.testPush.notConnected' })
    setOutcome({ kind: 'sending' })
    try {
      const own = await listOwnDevices(deps)
      if (own.kind !== 'devices' || own.current === null) return setOutcome({ kind: 'error', key: 'v2.testPush.notRegistered' })
      const input = testPushInput(own.current.deviceId, own.current.installationId, draft)
      const result = await withQueryDeadline(
        capMutateOrThrow(client, 'personalDeviceApp', 'sendSelfTestPush', input),
        'personalDeviceApp.sendSelfTestPush',
        TEST_PUSH_TIMEOUT_MS,
      )
      setOutcome({ kind: 'done', statusKey: statusKey(result.status), sent: result.status === 'sent', lines: mediaLines(result.media) })
    } catch (error: unknown) {
      log.warn('settings', 'test push failed', { error: error instanceof Error ? error.message : String(error) }) // i18n-ok: log detail
      setOutcome({ kind: 'error', key: isQueryDeadlineError(error) ? 'v2.testPush.timeout' : 'v2.testPush.status.failed' })
    }
  }

  return (
    <Section title={t('v2.testPush.title')} testID="test-push-panel">
      <View style={{ paddingHorizontal: SPACING.xl, paddingVertical: SPACING.lg, gap: SPACING.sm }}>
        <Text style={{ color: colors.foreground, fontSize: TYPOGRAPHY.size.md }}>{t('v2.testPush.kindsLabel')}</Text>
        <ChipMultiselect<TestPushKind>
          options={options}
          selected={kinds}
          onToggle={(kind) => setKinds(toggleKind(kinds, kind))}
          disabled={sending}
        />
        <Text style={{ color: colors.foregroundSubtle, fontSize: TYPOGRAPHY.size.sm }}>{t('v2.testPush.liveSoon')}</Text>
        <Text style={{ color: colors.foreground, fontSize: TYPOGRAPHY.size.md }}>{t('v2.testPush.cameraLabel')}</Text>
        <DeviceValueField
          kind="device"
          requires={CAMERA_REQUIRES}
          recentKey="test-push-camera"
          multiple={false}
          value={pickedDevices(cameraDeviceId === null ? [] : [cameraDeviceId])}
          onChange={(next) => setCameraDeviceId(deviceIdsOf(next)[0] ?? null)}
          emptyLabel={t('v2.testPush.cameraNone')}
          disabled={sending}
          testID="test-push-camera"
        />
        {ready ? null : <Text style={{ color: colors.warning, fontSize: TYPOGRAPHY.size.sm }}>{t('v2.testPush.needsCamera')}</Text>}
      </View>
      <Row
        icon={Send}
        label={t(sending ? 'v2.testPush.sending' : 'v2.testPush.send')}
        onPress={sending || !ready ? undefined : () => void send()}
        last={outcome.kind === 'idle' || outcome.kind === 'sending'}
        testID="test-push-send"
      />
      <Result outcome={outcome} />
    </Section>
  )
}

function Result({ outcome }: { readonly outcome: Outcome }): React.JSX.Element | null {
  const { t } = useTranslation()
  const { colors } = useTheme()
  if (outcome.kind === 'idle' || outcome.kind === 'sending') return null
  const line = (text: string, ok: boolean, key: string): React.JSX.Element => (
    <Text key={key} style={{ color: ok ? colors.success : colors.danger, fontSize: TYPOGRAPHY.size.sm }}>
      {text}
    </Text>
  )
  return (
    <View style={{ paddingHorizontal: SPACING.xl, paddingVertical: SPACING.lg, gap: SPACING.xs }} testID="test-push-result">
      {outcome.kind === 'error'
        ? line(t(outcome.key), false, 'error')
        : [
            line(t(outcome.statusKey), outcome.sent, 'status'),
            ...outcome.lines.map((m) =>
              line(
                `${t(KIND_LABEL_KEYS[m.kind])} · ${m.reasonKey === null ? t('v2.testPush.attached') : t(m.reasonKey)}`,
                m.attached,
                m.kind,
              ),
            ),
          ]}
    </View>
  )
}
