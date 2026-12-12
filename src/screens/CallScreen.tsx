/**
 * CallScreen — the answered doorbell call (planning#972).
 *
 * The layout is NOT designed yet (co-designed with the operator). It is the smallest screen that carries
 * the chain — a ring answered in the system call UI lands here on the camera's
 * live picture with the microphone open — and the real one is co-designed with
 * the operator. Everything on it is an existing piece: `LiveView` (the same
 * WebRTC session as the camera screen), `useIntercom` (the talk session), the
 * shared `ScreenHeader` and the kit `Button`.
 */
import { router } from 'expo-router'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Platform, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ScreenHeader } from '../components/ScreenHeader.js'
import { Button } from '../components/ui/Button.js'
import { FEATURE, useCameras } from '../data/use-cameras.js'
import { log } from '../lib/logger.js'
import { LiveView } from '../live/LiveView.js'
import { useIntercom } from '../live/use-intercom.js'
import { useTheme } from '../theme/theme-provider.js'
import { SCREEN_GUTTER, SPACING } from '../theme/tokens.js'
import { answeredCallServer, isAnsweredCall, talkStartDecision } from '../call/answered-ring.js'
import { ringReplyPorts } from '../call/ring-reply-ports.js'
import { replyToRing } from '../call/ring-reply.js'

/** How long talk waits for the system to hand over the call audio before starting anyway. */
const AUDIO_WAIT_MS = 1500

export interface CallScreenProps {
  readonly deviceId: number
  /** The hub's event id of the press; absent when the screen was opened by hand. */
  readonly callId?: string
}

export function CallScreen({ deviceId, callId }: CallScreenProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const { data: cameras } = useCameras()
  const camera = (cameras ?? []).find((c) => c.id === deviceId) ?? null
  // Unknown until the camera list answered: talk is not started on a guess.
  const hasTwoWayAudio = camera !== null && camera.features.includes(FEATURE.twoWayAudio)
  const name = camera?.name ?? t('v2.cameraDetail.fallbackName', { id: deviceId })

  const { talking, busy, error: talkError, toggle } = useIntercom(deviceId)
  const [audioActive, setAudioActive] = useState(false)
  const [waitedOut, setWaitedOut] = useState(false)
  const autoStarted = useRef(false)
  const closed = useRef(false)

  // The live state of the talk session, readable from a callback that must not re-subscribe.
  const talkingRef = useRef(talking)
  talkingRef.current = talking
  const toggleRef = useRef(toggle)
  toggleRef.current = toggle

  const close = useCallback(
    (cause: string, endSystemCall: boolean): void => {
      if (closed.current) return
      closed.current = true
      log.info('ring', 'call screen closing', { deviceId, cause })
      if (talkingRef.current) toggleRef.current()
      void (async () => {
        try {
          const kit = await import('dominevo-push-kit')
          await kit.stopRingTalkService()
          if (endSystemCall && callId !== undefined) await kit.endRingCall(callId)
        } catch (e) {
          log.warn('ring', 'call teardown failed', { deviceId, error: e instanceof Error ? e.message : String(e) })
        }
      })()
      if (router.canGoBack()) router.back()
      else router.replace('/')
    },
    [callId, deviceId],
  )

  // The system's side of the call: its audio hand-over, and an end that did not start here
  // (hang-up from the system call UI, the lock screen, a headset, or the hub's cancel).
  useEffect(() => {
    let cancelled = false
    const unsubscribes: Array<() => void> = []
    const timer = setTimeout(() => setWaitedOut(true), AUDIO_WAIT_MS)
    void (async () => {
      try {
        const kit = await import('dominevo-push-kit')
        if (cancelled || !kit.isRingAvailable) return
        unsubscribes.push(
          kit.onRingEvent('onRingAudio', (body) => setAudioActive(body['active'] === true)),
          kit.onRingEvent('onRingEnded', (body) => {
            if (callId !== undefined && body['callId'] === callId) {
              close(typeof body['cause'] === 'string' ? body['cause'] : 'ended', false)
            }
          }),
        )
        if (Platform.OS === 'android' && callId !== undefined) await kit.startRingTalkService(callId, deviceId, null)
      } catch (e) {
        log.warn('ring', 'call screen could not reach the ring module', {
          deviceId,
          error: e instanceof Error ? e.message : String(e),
        })
      }
    })()
    return () => {
      cancelled = true
      clearTimeout(timer)
      for (const unsubscribe of unsubscribes) unsubscribe()
    }
  }, [callId, close, deviceId])

  // The hub is told this phone answered, so the other phones stop ringing. Once per call, best effort.
  const replied = useRef(false)
  useEffect(() => {
    if (callId === undefined || replied.current || !isAnsweredCall(callId)) return
    replied.current = true
    void replyToRing('answer', { callId, serverId: answeredCallServer(callId) }, ringReplyPorts())
  }, [callId])

  // Answering IS asking to talk: the microphone opens once, without a second tap.
  // A link can open this route too; only an answered ring opens the microphone by itself.
  const decision = talkStartDecision({ answered: isAnsweredCall(callId), hasTwoWayAudio, audioActive, waitedOut })
  useEffect(() => {
    if (autoStarted.current || decision !== 'start') return
    autoStarted.current = true
    log.info('ring', 'talk starts with the answer', { deviceId, audioActive })
    toggleRef.current()
  }, [decision, deviceId, audioActive])

  // Leaving the screen any other way (back gesture) ends the call too.
  useEffect(() => () => close('unmount', true), [close])

  const status = talkError
    ? t('v2.cameraDetail.talkFailed')
    : camera !== null && !hasTwoWayAudio
      ? t('v2.call.listenOnly')
      : talking
        ? t('v2.call.talking')
        : t('v2.call.connecting')

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <ScreenHeader title={name} subtitle={status} onBack={() => close('back', true)} />
      <View style={styles.stage}>
        <LiveView deviceId={deviceId} muted={false} />
      </View>
      <View style={styles.actions}>
        {hasTwoWayAudio ? (
          <Button
            kind="secondary"
            size="lg"
            grow
            busy={busy}
            label={talking ? t('v2.call.muteMic') : t('v2.call.unmuteMic')}
            onPress={toggle}
            testID="call-mic"
          />
        ) : null}
        <Button kind="danger" size="lg" grow label={t('v2.call.hangUp')} onPress={() => close('hangup', true)} testID="call-hangup" />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  stage: { flex: 1 },
  actions: { flexDirection: 'row', gap: SPACING.lg, paddingHorizontal: SCREEN_GUTTER, paddingVertical: SPACING.xl },
})
