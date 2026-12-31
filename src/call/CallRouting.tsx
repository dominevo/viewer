import { router, useRootNavigationState } from 'expo-router'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Platform } from 'react-native'
import { useServer } from '../app/ServerProvider.js'
import { useNotice } from '../components/ui/confirm.js'
import { noteLinkOpened } from '../apps/launch-acts.js'
import { log } from '../lib/logger.js'
import { findServerForRelayHub, syncPushRegistration, useRegistrationStatus } from '../notifications/registration/runtime.js'
import { createRingDedupe, isAnsweredCall, parseAnsweredRing } from './answered-ring.js'
import { endCallsLeftBehind } from './call-over.js'
import { callSoundAtAnswer } from './call-sound-at-answer.js'
import { isCallLeftBehind, type CallSession } from './left-session.js'
import { followLiveProtocol } from './live-protocol-mirror.js'
import { tellRingHubOnScreen } from './ring-hub-mirror.js'
import { followRingPasses, type RingPassFollowing } from './ring-pass.js'
import { openAnsweredRing, serverForReply, type RingFlowPorts } from './ring-flow.js'
import { ringReplyPorts } from './ring-reply-ports.js'
import { replyToRing } from './ring-reply.js'

/**
 * Opens the call screen when a doorbell ring is answered (planning#972). Two doors, one screen: the native event
 * while the app is running, and the stored record for a ring answered before JS was up. It also hands the phone's
 * call token to the hub and the relay when the system issues or rotates it. Renders nothing.
 *
 * The push kit is imported lazily, like every other native door: a binary without the module (an OTA reaches those)
 * does nothing and never throws.
 */
export function CallRouting(): null {
  const navigationKey = useRootNavigationState()?.key
  const { loading, server, servers, token, personEpoch, switchServer } = useServer()
  const notice = useNotice()
  const { t } = useTranslation()
  const noticeRef = useRef({ notice, t })
  noticeRef.current = { notice, t }
  // Read at answer time: the server list and the active server change while the listener lives.
  const live = useRef({ activeId: server?.id ?? null, savedIds: servers.map((s) => s.id), switchServer })
  live.current = { activeId: server?.id ?? null, savedIds: servers.map((s) => s.id), switchServer }

  // Here and not on the call's page: a call with native sound has none when it is in the background.
  const session = useRef<CallSession | null>(null)
  useEffect(() => {
    if (loading) return
    const after: CallSession = {
      serverId: server?.id ?? null,
      person: personEpoch,
      isSignedIn: token !== null,
      savedServerIds: servers.map((s) => s.id),
    }
    const before = session.current
    session.current = after
    if (before !== null) endCallsLeftBehind((callServer) => isCallLeftBehind(before, after, callServer))
  }, [loading, server, servers, token, personEpoch])

  useEffect(() => (Platform.OS === 'web' ? undefined : followLiveProtocol()), [])

  // A first registration names a key slot that was not known before.
  const registration = useRegistrationStatus((status) => status.state)
  useEffect(() => {
    if (Platform.OS === 'web' || loading) return
    void tellRingHubOnScreen(token !== null, server?.id ?? null)
  }, [loading, server, token, registration])

  useEffect(() => {
    // The saved servers must be known before a ring can be placed on one.
    if (!navigationKey || loading) return undefined
    let cancelled = false
    const unsubscribes: Array<() => void> = []
    const isNew = createRingDedupe()
    let passes: RingPassFollowing | null = null
    const open = (raw: unknown, door: string): void => {
      const ring = parseAnsweredRing(raw)
      if (ring === null) {
        log.warn('ring', 'answered ring could not be read; nothing opened', { door })
        return
      }
      if (!isNew(ring)) return
      log.info('ring', 'answered; opening the call screen', { door, deviceId: ring.deviceId, hub: ring.hubId ?? 'none' })
      // An app opened by the answer heard nothing of the call yet.
      void passes?.read(ring.callId)
      void openAnsweredRing(ring, {
        activeServerId: () => live.current.activeId,
        savedServerIds: () => live.current.savedIds,
        serverIdForHub: findServerForRelayHub,
        switchServer: async (serverId) => ((await live.current.switchServer(serverId)).status === 'switched' ? 'switched' : 'failed'),
        soundOf: callSoundAtAnswer,
        navigate: (path) => {
          noteLinkOpened()
          router.navigate(path as Parameters<typeof router.navigate>[0])
        },
        warn: (message, detail) => log.warn('ring', message, detail),
        abandon: (abandoned) => {
          // iOS already fulfilled the answer: without this the system call stays live with the microphone held.
          void import('dominevo-push-kit').then((kit) => kit.endRingCall(abandoned.callId)).catch(() => undefined)
          const { notice: show, t: translate } = noticeRef.current
          show({ title: translate('v2.call.notOpenedTitle'), message: translate('v2.call.notOpenedMessage') })
        },
      })
    }
    void (async () => {
      try {
        const kit = await import('dominevo-push-kit')
        if (cancelled || !kit.isRingAvailable) return
        // Before the answer is heard: the pass of a ring does not wait for a screen.
        passes = followRingPasses(kit, () => live.current.savedIds.length)
        unsubscribes.push(passes.stop)
        unsubscribes.push(
          kit.onRingEvent('onRingAnswered', (body) => open(body, 'event')),
          // A new or rotated call token reaches the hub and the relay on the registration's own path.
          kit.onRingEvent('onVoipToken', () => void syncPushRegistration()),
          // Declined on the system call screen: the hub is told, best effort (its own timer ends a ring nobody answers).
          kit.onRingEvent('onRingEnded', (body) => void replyToDecline(body, {
            activeServerId: () => live.current.activeId,
            savedServerIds: () => live.current.savedIds,
            serverIdForHub: findServerForRelayHub,
          })),
        )
        if (__DEV__) {
          // A development build rings from the debugger console: `__simulateRing(<cameraId>)`.
          Object.assign(globalThis, {
            __simulateRing: (deviceId: number, name?: string): Promise<boolean> =>
              kit.simulateRing({
                v: 1,
                op: 'ring',
                cid: `sim-${Date.now()}`,
                dev: deviceId,
                ...(name === undefined ? {} : { nam: name }),
                exp: Date.now() + 30_000,
              }),
          })
        }
        const stored = await kit.consumeAnsweredRing()
        if (!cancelled && stored !== null) open(stored, 'stored')
      } catch (e) {
        log.warn('ring', 'ring routing did not start', { error: e instanceof Error ? e.message : String(e) })
      }
    })()
    return () => {
      cancelled = true
      for (const unsubscribe of unsubscribes) unsubscribe()
    }
  }, [navigationKey, loading])
  return null
}

async function replyToDecline(body: Readonly<Record<string, unknown>>, ports: Pick<RingFlowPorts, 'activeServerId' | 'savedServerIds' | 'serverIdForHub'>): Promise<void> {
  if (body['cause'] !== 'declined' || typeof body['callId'] !== 'string') return
  // An answered call's end is told by its follower (`call-over.ts`).
  if (isAnsweredCall(body['callId'])) return
  const hubId = typeof body['hubId'] === 'string' ? body['hubId'] : undefined
  const target = await serverForReply(hubId, ports)
  if (!target.placed) {
    log.warn('ring', 'decline could not be placed on a saved server; not sent')
    return
  }
  await replyToRing('decline', { callId: body['callId'], serverId: target.serverId }, ringReplyPorts())
}
