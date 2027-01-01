/**
 * Native audio-session control for the live stream + intercom (iOS/Android).
 *
 * iOS: the methods are added as an ObjC category on `WebRTCModule` (see
 * `plugins/audioSessionControl.ios.m`), so they live on
 * `NativeModules.WebRTCModule` next to the standard react-native-webrtc methods.
 * Android: a standalone `AudioSessionControl` native module.
 *
 * Why this matters for the WebView player: when the user starts talk-back, the
 * native react-native-webrtc mic session switches the shared `AVAudioSession`
 * category. Without explicitly configuring it for intercom (PlayAndRecord +
 * VideoChat mode + DefaultToSpeaker + MixWithOthers), the WKWebView's incoming
 * stream audio gets interrupted/rerouted and "the output audio stops reaching
 * the phone". `configureForIntercom()` on start + `configureForPlayback()` on
 * stop restores coexistence — the same flow V1 used (`src/lib/audioSessionControl`).
 *
 * Every call is null-guarded: on a platform / build where the native method is
 * absent it resolves to a no-op rather than throwing.
 */
import { NativeModules, Platform } from 'react-native'

type AudioModule = Record<string, ((...args: unknown[]) => Promise<unknown>) | undefined>

/** iOS: methods on WebRTCModule; Android: the standalone AudioSessionControl. */
const mod: AudioModule | undefined =
  Platform.OS === 'ios'
    ? (NativeModules.WebRTCModule as AudioModule | undefined)
    : (NativeModules.AudioSessionControl as AudioModule | undefined)

/** True when the native bridge exposes the audio-session methods (real build). */
export function hasAudioSessionControl(): boolean {
  return typeof mod?.configureForIntercom === 'function'
}

/**
 * Switch the audio session to PLAYBACK (no mic). Hides the orange mic indicator
 * and lets other apps / the WebView keep playing. Call when talk-back ends.
 */
export function configureForPlayback(): Promise<void> {
  const fn = mod?.configureForPlayback
  if (!fn) return Promise.resolve()
  return fn().then(() => undefined)
}

/**
 * Switch the audio session to INTERCOM (PlayAndRecord, VideoChat mode, speaker,
 * mix-with-others). Call right before opening the mic for talk-back.
 */
export function configureForIntercom(): Promise<void> {
  const fn = mod?.configureForIntercom
  if (!fn) return Promise.resolve()
  return fn().then(() => undefined)
}

type VolumeModule = Partial<Record<'setCategory' | 'setActive', (...args: unknown[]) => void>>

/**
 * iOS: the volume module of the binary. It is made the first time it is asked for, and then sets the session to
 * ambient and activates it by itself, so it is asked for BEFORE the category is set, never after. `undefined`: an older
 * binary, where nothing but this file touches the session.
 */
const volumeModule = (): VolumeModule | undefined =>
  Platform.OS === 'ios' ? (NativeModules.VolumeManager as VolumeModule | undefined) : undefined

/**
 * iOS: the camera's sound is heard with the phone on silent, beside other apps' music. The category that is in force
 * without this, ambient, obeys the silent switch. `setCategory` failing is only in the phone's own log: the binary
 * answers the same either way.
 */
export async function listenOnSilent(): Promise<void> {
  const volume = volumeModule()
  await configureForPlayback()
  // An interruption (an alarm, a phone call) leaves the session inactive. Active, it mixes: no music stops.
  volume?.setActive?.(true, false)
}

/** iOS: as the app starts: other apps' sound goes on, and the silent switch is obeyed. */
export function listenNoMore(): void {
  volumeModule()?.setCategory?.('Ambient', true)
}
