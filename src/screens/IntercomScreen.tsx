/**
 * Intercom (`/intercom`): the household walkie-talkie (planning#1305). Groups and devices with a hold-to-talk control
 * per row, a talking view while the floor is held, and this device's own switches (do not disturb, can be called).
 * The system push-to-talk UI covers day-to-day talking once the channel is joined; opening the screen joins it.
 */
import React from 'react'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'

import { ScreenHeader } from '../components/ScreenHeader.js'
import { EmptyState } from '../components/ui/EmptyState.js'
import { KeyboardAwareScrollView } from '../components/ui/KeyboardInset.js'
import { Row } from '../components/ui/Row.js'
import { Section } from '../components/ui/Section.js'
import { ToggleRow } from '../components/ui/ToggleRow.js'
import { HoldToTalkButton } from '../intercom/HoldToTalkButton.js'
import { isTalkable, type IntercomList, type IntercomRow } from '../intercom/intercom-model.js'
import { useIntercom, type IntercomHandle } from '../intercom/use-intercom.js'
import { BellOff, Mic, Radio, Smartphone, Users } from '../lib/icons.js'
import { PERSONAL_DEVICE_SETUP_ROUTE } from './settings/PersonalDeviceSection.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SCREEN_GUTTER, SPACING, TYPOGRAPHY } from '../theme/tokens.js'

function rowDescription(row: IntercomRow, t: (key: string) => string): string | undefined {
  if (row.state === 'dnd') return t('v2.intercom.dnd')
  if (row.state === 'unreachable') return t('v2.intercom.unreachable')
  if (row.ref.kind === 'group') return t('v2.intercom.members')
  return row.ownerName ?? undefined
}

interface TargetRowsProps {
  readonly rows: readonly IntercomRow[]
  readonly handle: IntercomHandle
}

function TargetRows({ rows, handle }: TargetRowsProps): React.JSX.Element {
  const { t } = useTranslation()
  const { talk } = handle
  return (
    <>
      {rows.map((row, index) => {
        const active = (talk.phase === 'starting' || talk.phase === 'talking') && talk.target.key === row.key
        const busyElsewhere = talk.phase === 'starting' || talk.phase === 'talking'
        return (
          <Row
            key={row.key}
            testID={`intercom-row-${row.key}`}
            icon={row.ref.kind === 'group' ? Users : row.state === 'dnd' ? BellOff : Radio}
            label={row.name}
            description={rowDescription(row, t)}
            disabled={!isTalkable(row)}
            last={index === rows.length - 1}
            right={
              <HoldToTalkButton
                testID={`intercom-talk-${row.key}`}
                name={row.name}
                active={active}
                disabled={!isTalkable(row) || (busyElsewhere && !active)}
                onPressIn={() => handle.press(row)}
                onPressOut={handle.release}
              />
            }
          />
        )
      })}
    </>
  )
}

function Lists({ list, handle }: { readonly list: IntercomList; readonly handle: IntercomHandle }): React.JSX.Element {
  const { t } = useTranslation()
  return (
    <>
      {list.groups.length > 0 ? (
        <Section title={t('v2.intercom.groupsTitle')}>
          <TargetRows rows={list.groups} handle={handle} />
        </Section>
      ) : null}
      {list.devices.length > 0 ? (
        <Section title={t('v2.intercom.devicesTitle')}>
          <TargetRows rows={list.devices} handle={handle} />
        </Section>
      ) : null}
    </>
  )
}

function OwnSwitches({ handle }: { readonly handle: IntercomHandle }): React.JSX.Element {
  const { t } = useTranslation()
  return (
    <Section title={t('v2.intercom.thisDevice')}>
      <ToggleRow
        icon={BellOff}
        label={t('v2.intercom.dndRow')}
        description={t('v2.intercom.dndRowDesc')}
        value={handle.doNotDisturb}
        onValueChange={handle.setDoNotDisturb}
        switchTestID="intercom-dnd"
        haptic="action"
      />
      <Row
        icon={Mic}
        label={t('v2.intercom.calledRow')}
        value={handle.canBeCalled ? t('v2.intercom.calledYes') : t('v2.intercom.calledNo')}
        last
        testID="intercom-called"
      />
    </Section>
  )
}

function TalkingOverlay({ handle }: { readonly handle: IntercomHandle }): React.JSX.Element | null {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { talk } = handle
  if (talk.phase !== 'starting' && talk.phase !== 'talking') return null
  return (
    <View pointerEvents="none" testID="intercom-talking" style={[StyleSheet.absoluteFill, styles.overlay, { backgroundColor: colors.scrim }]}>
      <View style={[styles.card, { backgroundColor: colors.backgroundElevated }]}>
        <Mic size={36} color={colors.primary} />
        <Text style={{ color: colors.foreground, fontSize: TYPOGRAPHY.size.lg, textAlign: 'center' }}>
          {t('v2.intercom.talkingTo', { name: talk.target.name })}
        </Text>
        <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.sm }}>
          {talk.phase === 'starting' ? t('v2.intercom.starting') : t('v2.intercom.releaseToStop')}
        </Text>
      </View>
    </View>
  )
}

function Body({ handle }: { readonly handle: IntercomHandle }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const router = useRouter()
  const { targets, talk } = handle
  if (handle.support === 'supported' && handle.registration === 'missing') {
    return (
      <EmptyState
        testID="intercom-not-set-up"
        icon={Smartphone}
        title={t('v2.intercom.notSetUpTitle')}
        body={t('v2.intercom.notSetUpBody')}
        action={{ label: t('v2.intercom.notSetUpAction'), onPress: () => router.push(PERSONAL_DEVICE_SETUP_ROUTE) }}
      />
    )
  }
  const reading = handle.support === 'supported' && (handle.registration === null || targets === null)
  if (handle.support === 'checking' || reading) {
    return (
      <View style={styles.center} testID="intercom-checking">
        <ActivityIndicator color={colors.foregroundMuted} />
        <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.md }}>{t('v2.intercom.checking')}</Text>
      </View>
    )
  }
  if (handle.support === 'unsupported') {
    return <EmptyState testID="intercom-unsupported" icon={Radio} title={t('v2.intercom.unsupportedTitle')} body={t('v2.intercom.unsupportedBody')} />
  }
  if (targets === null || targets.status === 'unanswered') {
    return (
      <EmptyState
        testID="intercom-unanswered"
        tone="danger"
        icon={Radio}
        title={t('v2.intercom.unansweredTitle')}
        body={t('v2.intercom.unansweredBody')}
        action={{ label: t('v2.intercom.retry'), onPress: handle.refresh }}
      />
    )
  }
  const empty = targets.list.groups.length === 0 && targets.list.devices.length === 0
  return (
    <KeyboardAwareScrollView contentContainerStyle={styles.content}>
      {talk.phase === 'refused' ? (
        <Section>
          <Row
            testID="intercom-refused"
            icon={Radio}
            danger
            label={t('v2.intercom.refusedTitle')}
            description={t('v2.intercom.refusedBody', { name: talk.target.name })}
            onPress={handle.dismissRefusal}
            last
          />
        </Section>
      ) : null}
      {empty ? (
        <EmptyState fill={false} testID="intercom-empty" icon={Users} title={t('v2.intercom.emptyTitle')} body={t('v2.intercom.emptyBody')} />
      ) : (
        <Lists list={targets.list} handle={handle} />
      )}
      <OwnSwitches handle={handle} />
      <Text style={{ color: colors.foregroundSubtle, fontSize: TYPOGRAPHY.size.sm, lineHeight: 18 }}>{t('v2.intercom.systemHint')}</Text>
    </KeyboardAwareScrollView>
  )
}

export function IntercomScreen(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const handle = useIntercom()
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }} testID="intercom-screen">
      <ScreenHeader title={t('v2.intercom.title')} />
      <Body handle={handle} />
      <TalkingOverlay handle={handle} />
    </View>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING.xl, paddingBottom: SPACING['3xl'], gap: SPACING['2xl'] },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: SPACING.lg },
  overlay: { alignItems: 'center', justifyContent: 'center' },
  card: { alignItems: 'center', gap: SPACING.lg, padding: SPACING['2xl'], borderRadius: RADIUS.xl, minWidth: 240 },
})
