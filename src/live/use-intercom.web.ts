/**
 * useIntercom (web) — talk-back delegated to the player iframe. The single-camera
 * `LiveView.web` registers an `EmbedChannel` for the device; this hook posts
 * `setMic` and mirrors the embed's `micState`. The microphone and the way to the
 * hub are the page's (`EmbedPlayerPage`), so no react-native-webrtc here.
 */
import type { IntercomController } from './use-intercom.js'
import { usePageIntercom } from './use-page-intercom.js'

export function useIntercom(deviceId: number): IntercomController {
  return usePageIntercom(deviceId).controller
}
