/** What both call screens look like: the camera's name over one line of words, its live picture and two buttons. */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { ScreenHeader } from '../components/ScreenHeader.js'
import { Button } from '../components/ui/Button.js'
import { RenderErrorBoundary } from '../components/ui/RenderErrorBoundary.js'
import { log } from '../lib/logger.js'
import { FEATURE, useCameras } from '../data/use-cameras.js'
import { LiveView } from '../live/LiveView.js'
import { useTheme } from '../theme/theme-provider.js'
import { SCREEN_GUTTER, SPACING } from '../theme/tokens.js'

export function useCallCamera(deviceId: number) {
  const { t } = useTranslation()
  const { data: cameras } = useCameras()
  const camera = (cameras ?? []).find((c) => c.id === deviceId) ?? null
  // Unknown until the camera list answered: talk is not started on a guess.
  const hasTwoWayAudio = camera !== null && camera.features.includes(FEATURE.twoWayAudio)
  const name = camera?.name ?? t('v2.cameraDetail.fallbackName', { id: deviceId })
  return { camera, hasTwoWayAudio, name }
}

export interface CallMicButton {
  readonly busy: boolean
  readonly label: string
  readonly onPress: () => void
}

export interface CallFrameProps {
  readonly deviceId: number
  readonly view: ReturnType<typeof useCallCamera>
  readonly status: string
  /** A muted picture is a small one for the player: it asks for no microphone and is no talk target. */
  readonly muted: boolean
  readonly mic: CallMicButton | null
  readonly close: (cause: string) => void
  /** Set on a call that failed: its two buttons are "open the camera" and "close". */
  readonly openCamera?: (() => void) | undefined
}

export function CallFrame({ deviceId, view, status, muted, mic, close, openCamera }: CallFrameProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const { camera, name } = view
  // A failed call mounts none: it would keep a session on the camera, and a battery doorbell awake.
  const picture = openCamera !== undefined ? null : (
    <LiveView
      deviceId={deviceId}
      power={camera === null ? undefined : camera.features.includes(FEATURE.battery) ? 'battery' : 'mains'}
      muted={muted}
      isTile={muted}
    />
  )
  const lost = (error: Error): void => {
    log.warn('ring', 'the picture of the call failed', { tags: { deviceId }, error: error.message })
  }
  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <ScreenHeader title={name} subtitle={status} onBack={() => close('back')} />
      <View style={styles.stage}>
        {/* A muted picture carries no sound: losing it leaves the call and its buttons. */}
        {muted ? <RenderErrorBoundary fallback={null} onError={lost}>{picture}</RenderErrorBoundary> : picture}
      </View>
      <View style={styles.actions}>
        {openCamera === undefined ? (
          <>
            {mic === null ? null : (
              <Button kind="secondary" size="lg" grow busy={mic.busy} label={mic.label} onPress={mic.onPress} testID="call-mic" />
            )}
            <Button kind="danger" size="lg" grow label={t('v2.call.hangUp')} onPress={() => close('hangup')} testID="call-hangup" />
          </>
        ) : (
          <>
            <Button kind="primary" size="lg" grow label={t('v2.call.openCamera')} onPress={openCamera} testID="call-open-camera" />
            <Button kind="secondary" size="lg" grow label={t('v2.common.close')} onPress={() => close('close')} testID="call-close-failed" />
          </>
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  stage: { flex: 1 },
  actions: { flexDirection: 'row', gap: SPACING.lg, paddingHorizontal: SCREEN_GUTTER, paddingVertical: SPACING.xl },
})
