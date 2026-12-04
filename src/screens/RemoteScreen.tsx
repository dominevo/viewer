/**
 * RemoteScreen — a device's TV / IR remote, full screen.
 *
 * A stacked route over the tabs (`/remote/<deviceId>`), opened from the remote
 * sheet. It draws the same saved layout as the sheet ({@link RemoteKeyPad})
 * and sends presses through the same `useRemotePress`. The viewer never edits
 * a layout. Group titles are not drawn: a group is a frame or a gap.
 */
import React from 'react'
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ScreenHeader } from '../components/ScreenHeader.js'
import { FullScreenFrame, fullScreenBottomPad } from '../components/FullScreenFrame.js'
import { EmptyState } from '../components/ui/EmptyState.js'
import { RemoteKeyPad, REMOTE_SCREEN_MAX_WIDTH } from '../components/camera/remote/RemoteKeyPad.js'
import { useCanActuate } from '../hooks/use-user-scope.js'
import { useHasFeature } from '../data/use-me.js'
import { remoteFailureText, useRemoteCommands, useRemoteLayout, useRemotePress } from '../data/use-remote.js'
import { useMediaPlayerStatus, type MediaPlayerStatus } from '../data/use-accessory-controls-ext.js'
import { RemoteControl } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../theme/tokens.js'

export interface RemoteScreenProps {
  readonly deviceId: number
  readonly deviceName: string
}

type Translate = (key: string) => string

function powerSubtitle(
  status: MediaPlayerStatus | null | undefined,
  loading: boolean,
  t: Translate,
): string | undefined {
  if (loading) return undefined
  if (status?.state === undefined) return t('v2.accessories.stateUnknown')
  return t(`v2.accessories.mediaState.${status.state}`)
}

export function RemoteScreen({ deviceId, deviceName }: RemoteScreenProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const canActuate = useCanActuate()
  const hasRemote = useHasFeature('device.remote')
  const commands = useRemoteCommands(deviceId, true, true)
  const templateId = commands.data?.layoutTemplateId ?? null
  const layout = useRemoteLayout(deviceId, templateId, true, true)
  const status = useMediaPlayerStatus(deviceId, true)
  const { press, selectSource, failure, detail } = useRemotePress(deviceId)
  const bound = new Set(commands.data?.roles ?? [])
  const waiting =
    commands.isLoading || (templateId !== null && layout.isLoading && layout.data == null)
  const title = deviceName === '' ? t('v2.accessories.remote') : t('v2.remote.title', { name: deviceName })
  const failed = commands.isError ? commands.error : layout.isError ? layout.error : null

  let body: React.JSX.Element
  if (!canActuate || !hasRemote) {
    body = <EmptyState icon={RemoteControl} title={t('v2.access.notForYourAccount')} testID="remote-no-access" />
  } else if (waiting) {
    body = <ActivityIndicator color={colors.foregroundMuted} testID="remote-loading" />
  } else if (failed !== null) {
    body = (
      <EmptyState
        tone="danger"
        title={t('v2.remote.unreadable')}
        body={failed instanceof Error ? failed.message : String(failed)}
        action={layout.isError ? { label: t('common.retry'), onPress: () => void layout.refetch() } : undefined}
        testID="remote-error"
      />
    )
  } else if (commands.data == null || commands.data.roles.length === 0) {
    body = <EmptyState icon={RemoteControl} title={t('v2.remote.failure.no-remote')} testID="remote-none" />
  } else if (layout.data == null) {
    body = <EmptyState icon={RemoteControl} title={t('v2.remote.noLayout')} testID="remote-no-layout" />
  } else {
    body = (
      <RemoteKeyPad
        layout={layout.data}
        bound={bound}
        names={commands.data?.names}
        maxWidth={REMOTE_SCREEN_MAX_WIDTH}
        sources={commands.data?.sources}
        currentSource={status.data?.source ?? null}
        onSelectSource={(name) => void selectSource(name)}
        onPress={press}
      />
    )
  }

  return (
    <FullScreenFrame testID="remote-screen">
      <ScreenHeader
        title={title}
        subtitle={powerSubtitle(status.data, status.isLoading && status.data == null, t)}
      />
      <ScrollView testID="remote-body" contentContainerStyle={[styles.body, { paddingBottom: fullScreenBottomPad(insets.bottom) }]}>
        {body}
        {failure !== null ? (
          <Text
            accessibilityRole="alert"
            testID="remote-failure"
            style={[styles.failure, { color: colors.danger, borderColor: colors.danger }]}
          >
            {remoteFailureText(t(`v2.remote.failure.${failure}`), detail)}
          </Text>
        ) : null}
      </ScrollView>
    </FullScreenFrame>
  )
}

const styles = StyleSheet.create({
  body: { padding: SPACING.xl, alignItems: 'center', gap: SPACING.xl },
  failure: {
    alignSelf: 'stretch',
    maxWidth: REMOTE_SCREEN_MAX_WIDTH,
    padding: SPACING.lg,
    borderWidth: 1,
    borderRadius: RADIUS.lg,
    fontSize: TYPOGRAPHY.size.md,
    fontWeight: TYPOGRAPHY.weight.medium,
  },
})
