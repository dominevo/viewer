/**
 * useIntercom — two-way audio (talk-back) for a camera, native implementation.
 *
 * Intercom is a SEPARATE, audio-only WebRTC session from the live video and
 * uses the SERVER-OFFER pattern (the dual of the video client-offer flow):
 *   1. `intercom.startSession({ deviceId })` → the server returns an SDP offer
 *      whose single audio m-line wants the CLIENT's mic (client → server).
 *   2. The client captures the mic (`getUserMedia`), adds the track, answers,
 *      and — because the cap exposes NO trickle methods — waits for ICE to
 *      gather into the answer SDP before posting it.
 *   3. `intercom.handleAnswer({ deviceId, sessionId, sdpAnswer })` completes it.
 *      The server decodes the Opus uplink and transcodes to the camera's talk
 *      codec. `intercom.stopSession` (or 30s idle) tears it down.
 *
 * react-native-webrtc is native-only, so this module has a `.web` stub.
 *
 * That is the way of a camera whose picture comes over WebRTC, and of an answered
 * ring call. A picture on the hub's media connection is talked over by its page
 * (`use-page-intercom.ts`, planning#1368), and this opens nothing. With the hub's protocol chosen it opens nothing
 * either while there is no such page: it says that talking is not possible now.
 *
 * Audio routing: talk-back captures the mic via react-native-webrtc, which
 * flips the shared AVAudioSession to a record category. On the iOS WebView
 * player the live video+audio plays in a SEPARATE WKWebView audio engine, so we
 * must explicitly `configureForIntercom()` (PlayAndRecord + MixWithOthers) on
 * start and `configureForPlayback()` on stop — otherwise the WebView's stream
 * audio gets interrupted ("audio output stops reaching the phone").
 *
 * Lifecycle is logged via `[intercom]` console.warn lines (captured by the
 * native log bridge) so talk-back can be diagnosed on-device.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { RTCPeerConnection, RTCSessionDescription, type MediaStream } from 'react-native-webrtc'
import { useConnection } from '../connection/ConnectionProvider.js'
import {
  configureForIntercom,
  configureForPlayback,
  hasAudioSessionControl,
} from '../audio/audio-session.js'
import { captureMicStream } from './mic-capture.js'
import { useAudioClaim } from '../audio/use-audio-claim.js'
import { useDeviceSettingsStore } from '../store/device-settings-store.js'
import { decideTalkToggle, isMicLive, restoresPlayback } from './talk-toggle.js'
import { usePageIntercom } from './use-page-intercom.js'
import { usePageTalkAudio } from './use-page-talk-audio.js'

/** Diagnostic tag for the native-captured logs. */
const LOG = '[intercom]'

export interface IntercomController {
  /** True while the microphone is live (in a ring call: session open AND not muted). */
  readonly talking: boolean
  /** True while starting/stopping (toggle is a no-op until it settles). */
  readonly busy: boolean
  /** Why the last press failed, or null. For a person: `t(talkErrorKey(error))`. */
  readonly error: string | null
  /** Toggle the talk session on/off. */
  readonly toggle: () => void
}

interface PcIceTarget {
  readonly iceGatheringState: string
  addEventListener(type: 'icegatheringstatechange', listener: () => void): void
  removeEventListener(type: 'icegatheringstatechange', listener: () => void): void
  readonly localDescription: { sdp: string } | null
}

/** Resolve once ICE has gathered enough for a non-trickle answer: as soon as a
 *  host candidate is in the SDP (LAN/direct needs only that), else when
 *  gathering completes, with a hard cap so a slow relay can't hang the toggle. */
function waitForIceGathering(pc: PcIceTarget): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve()
  return new Promise<void>((resolve) => {
    let settled = false
    let poll: ReturnType<typeof setInterval> | undefined
    const finish = (): void => {
      if (settled) return
      settled = true
      if (poll) clearInterval(poll)
      pc.removeEventListener('icegatheringstatechange', onChange)
      resolve()
    }
    const onChange = (): void => {
      if (pc.iceGatheringState === 'complete') finish()
    }
    pc.addEventListener('icegatheringstatechange', onChange)
    const start = Date.now()
    poll = setInterval(() => {
      const sdp = pc.localDescription?.sdp ?? ''
      if (/ typ host/.test(sdp) && Date.now() - start >= 400) finish()
    }, 100)
    setTimeout(finish, 2500)
  })
}

/** With the hub's protocol only a page talks. An answered ring call is the exception. */
const isLeftToPage = (ringCall: boolean): boolean =>
  !ringCall && useDeviceSettingsStore.getState().settings.liveProtocol === 'hub'

/**
 * `ringCall`: the screen is an answered ring call. The system owns the call's audio session, so the first toggle opens
 * the talk session and every later one only mutes/unmutes its track; the session and the audio category stay up until
 * the screen unmounts (the call is over). Outside a ring call a toggle opens and closes the session.
 */
export function useIntercom(deviceId: number, ringCall = false): IntercomController {
  const { controller } = useConnection()
  const [sessionOpen, setSessionOpen] = useState(false)
  const [muted, setMuted] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const talking = isMicLive({ ringCall, sessionOpen, muted })
  // Talk-back owns the audio session from the start request until it is closed, failed or the screen is gone.
  const earlyClaim = useAudioClaim('intercom', sessionOpen || busy)

  const pcRef = useRef<RTCPeerConnection | null>(null)
  const micRef = useRef<MediaStream | null>(null)
  const sessionRef = useRef<string | null>(null)
  const offersHub = useDeviceSettingsStore((s) => s.settings.liveProtocol === 'hub')

  const stop = useCallback(async (restorePlayback: boolean): Promise<void> => {
    const system = controller.getSystem()
    const sid = sessionRef.current
    console.warn(LOG, 'stop: tearing down', { deviceId, sessionId: sid })
    micRef.current?.getTracks().forEach((t) => t.stop())
    micRef.current = null
    pcRef.current?.close()
    pcRef.current = null
    sessionRef.current = null
    if (system && sid) {
      try {
        await system.trpcClient.intercom.stopSession.mutate({ deviceId, sessionId: sid })
      } catch (e) {
        // best-effort — the server also auto-closes on idle
        console.warn(LOG, 'stop: stopSession failed', e instanceof Error ? e.message : String(e))
      }
    }
    // Restore the playback-only session so the live stream audio resumes (never under a live ring call).
    if (!restorePlayback) return
    try {
      await configureForPlayback()
      console.warn(LOG, 'stop: audio session restored to playback')
    } catch (e) {
      console.warn(LOG, 'stop: configureForPlayback failed', e instanceof Error ? e.message : String(e))
    }
  }, [controller, deviceId])

  const start = useCallback(async (): Promise<void> => {
    const system = controller.getSystem()
    if (!system) throw new Error('no-connection')
    /** The protocol may be changed while this is on its way; what it has opened by then is closed by the failure. */
    const stopIfLeftToPage = (): void => {
      if (isLeftToPage(ringCall)) throw new Error('talk-live')
    }
    console.warn(LOG, 'start: opening talk-back', { deviceId, audioCtrl: hasAudioSessionControl() })

    // Switch the shared audio session to intercom (PlayAndRecord + speaker +
    // mix-with-others) BEFORE opening the mic, so the WebView's stream audio
    // keeps playing and talk-back routes to the speaker.
    try {
      await configureForIntercom()
      console.warn(LOG, 'start: audio session set to intercom')
    } catch (e) {
      console.warn(LOG, 'start: configureForIntercom failed', e instanceof Error ? e.message : String(e))
    }

    // TURN/STUN so a remote/CGNAT client can reach the server (best-effort).
    const turn = await system.trpcClient.turnProvider.getTurnServers.query().catch(() => [])
    const iceServers = turn.map((s) => ({
      urls: typeof s.urls === 'string' ? s.urls : [...s.urls],
      ...(s.username !== undefined ? { username: s.username } : {}),
      ...(s.credential !== undefined ? { credential: s.credential } : {}),
    }))

    stopIfLeftToPage()
    const { sessionId, sdpOffer } = await system.trpcClient.intercom.startSession.mutate({ deviceId })
    sessionRef.current = sessionId
    console.warn(LOG, 'start: server offer received', { sessionId })
    stopIfLeftToPage()

    const pc = new RTCPeerConnection({ iceServers })
    pcRef.current = pc
    // Diagnostic: log ICE transitions (talk-back never pairing = black-audio).
    const pcEvents = pc as unknown as {
      addEventListener(type: 'iceconnectionstatechange', listener: () => void): void
      readonly iceConnectionState: string
    }
    pcEvents.addEventListener('iceconnectionstatechange', () => {
      console.warn(LOG, 'iceConnectionState', pcEvents.iceConnectionState)
    })

    // Apply the server's offer first so the audio transceiver exists, then
    // attach the mic to send on it and answer.
    await pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: sdpOffer }))
    // Capture via the native path directly — the library's JS getUserMedia
    // permission gate is unreliable under the New Architecture and spuriously
    // rejects granted mics (see mic-capture.ts).
    const mic = await captureMicStream()
    micRef.current = mic
    stopIfLeftToPage()
    mic.getTracks().forEach((track) => pc.addTrack(track, mic))
    console.warn(LOG, 'start: mic captured + added', { tracks: mic.getTracks().length })

    const answer = await pc.createAnswer()
    await pc.setLocalDescription(answer)
    await waitForIceGathering(pc as unknown as PcIceTarget)

    await system.trpcClient.intercom.handleAnswer.mutate({
      deviceId,
      sessionId,
      sdpAnswer: pc.localDescription?.sdp ?? '',
    })
    stopIfLeftToPage()
    console.warn(LOG, 'start: answer posted — talk-back live')
  }, [controller, deviceId, ringCall])

  const toggle = useCallback((): void => {
    if (busy) return
    setError(null)
    const action = decideTalkToggle({ ringCall, sessionOpen, muted })
    if (action === 'mute' || action === 'unmute') {
      const live = action === 'unmute'
      micRef.current?.getAudioTracks().forEach((track) => {
        track.enabled = live
      })
      setMuted(!live)
      return
    }
    if (action === 'start' && isLeftToPage(ringCall)) {
      // A turn later, so that the same words are said again for the next press.
      void Promise.resolve().then(() => setError('talk-live'))
      return
    }
    // The claim must exist before start() reconfigures the session: the effect-based one only lands after the commit.
    if (action === 'start') earlyClaim.take()
    setBusy(true)
    if (action === 'stop') {
      void stop(restoresPlayback({ ringCall, callEnded: false })).finally(() => {
        setSessionOpen(false)
        setBusy(false)
      })
    } else {
      void start()
        .then(() => {
          setMuted(false)
          setSessionOpen(true)
        })
        .catch((e: unknown) => {
          earlyClaim.drop()
          setError(e instanceof Error ? e.message : 'intercom-failed')
          void stop(restoresPlayback({ ringCall, callEnded: false }))
          setSessionOpen(false)
        })
        .finally(() => setBusy(false))
    }
  }, [busy, ringCall, sessionOpen, muted, start, stop, earlyClaim])

  // The hub's protocol chosen with a talk of this hook open: it is closed.
  useEffect(() => {
    if (!offersHub || ringCall || (pcRef.current === null && sessionRef.current === null)) return
    void stop(restoresPlayback({ ringCall, callEnded: false })).finally(() => setSessionOpen(false))
  }, [offersHub, ringCall, stop])

  // Tear the session down on unmount (leaving the screen ends talk-back, and the call).
  useEffect(() => {
    return () => {
      void stop(restoresPlayback({ ringCall, callEnded: true }))
    }
  }, [stop, ringCall])

  const page = usePageIntercom(deviceId, usePageTalkAudio(deviceId))
  // A session of its own that is open is closed by the button that opened it.
  return page.isThere && !ringCall && !sessionOpen && !busy ? page.controller : { talking, busy, error, toggle }
}
