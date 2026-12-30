/**
 * ReadyViewHost — draws the ready live view (planning#1368). What it is, and when it exists, is in `ready-view.ts`.
 *
 * Mounted once, in the tabs screen, after the tabs' content: over the lists and behind the camera page, which lets it
 * through its picture box. It takes no touch and says nothing to a screen reader: both belong to the camera page.
 *
 * Unused, it stays in the window at no opacity. A web view that is taken out of the window, or put outside it, is slowed
 * down by the system within seconds, and a picture in picture window closes with it.
 */
import React, { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { AppState, Platform, StyleSheet, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { WebView } from 'react-native-webview'

import { useServer } from '../../app/ServerProvider.js'
import { useConnection } from '../../connection/ConnectionProvider.js'
import { useLiveHubUrl } from '../../connection/use-live-hub-url.js'
import { useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { useHubWordStore } from '../../store/hub-word-store.js'
import { useTheme } from '../../theme/theme-provider.js'
import { answerChannelRequest } from '../answer-channel-request.js'
import { answerTicketRequest } from '../answer-ticket-request.js'
import { WAITING_PAGE_CONFIG } from '../../lib/page-camera.js'
import { parseHubWord } from '../../lib/hub-word.js'
import { channelAnswerScript, parseChannelRequest } from '../page-channel.js'
import { parseTicketRequest, ticketAnswerScript } from '../page-ticket.js'
import { pageTokenScript } from '../page-token.js'
import { audioOwners } from '../../audio/audio-owners.js'
import { useAudioClaim } from '../../audio/use-audio-claim.js'
import { useNativeEmbedSource } from '../use-native-embed-source.js'
import { readyView } from './ready-view.js'
import { useMediaCaptureGrant, useStayOnPage } from '../web-view-page.js'

const BOOT_SCRIPT = `window.__DOMINEVO_EMBED__ = ${JSON.stringify(WAITING_PAGE_CONFIG)}; true;`

export function ReadyViewHost(): React.JSX.Element | null {
  const on = useDeviceSettingsStore((s) => s.settings.readyLiveView)
  return on && Platform.OS !== 'web' ? <Host /> : null
}

function Host(): React.JSX.Element | null {
  const { token } = useServer()
  const serverUrl = useLiveHubUrl()
  const { mounted, generation, windowSound } = useSyncExternalStore(readyView.subscribe, readyView.getSnapshot)
  useAudioClaim('live', windowSound)
  // After the claim above, so that only what starts to sound later counts. A claim may still go: the camera page's own.
  useEffect(() => {
    if (!windowSound) return undefined
    let known = audioOwners.held().length
    return audioOwners.subscribe(() => {
      const held = audioOwners.held().length
      const another = held > known
      known = held
      if (another) readyView.endWindow('other sound')
    })
  }, [windowSound])

  useEffect(() => {
    const close = readyView.open()
    if (AppState.currentState === 'background') readyView.background()
    const change = AppState.addEventListener('change', (next) => {
      if (next === 'background') readyView.background()
      else if (next === 'active') readyView.foreground()
    })
    const memory = AppState.addEventListener('memoryWarning', () => readyView.memoryWarning())
    return () => {
      change.remove()
      memory.remove()
      close()
    }
  }, [])
  useEffect(() => {
    if (token !== null && token.length > 0) readyView.renewToken(pageTokenScript(token))
  }, [token])

  if (!mounted || serverUrl === null) return null
  return <ReadyPage key={generation} serverUrl={serverUrl} />
}

function ReadyPage({ serverUrl }: { readonly serverUrl: string }): React.JSX.Element | null {
  const { colors } = useTheme()
  const { controller } = useConnection()
  const { shown, placement } = useSyncExternalStore(readyView.subscribe, readyView.getSnapshot)
  const camera = useSyncExternalStore(readyView.subscribe, readyView.camera)
  const captureGrant = useMediaCaptureGrant(camera)
  const surfaceRef = useRef<React.ComponentRef<typeof WebView> | null>(null)
  const { source, readAccessUri, reportLoadFailure, reportEmbedAlive } = useNativeEmbedSource(serverUrl, 'player')
  const confinement = useStayOnPage(source?.uri ?? null, camera)
  const hold = useCallback((view: React.ComponentRef<typeof WebView> | null) => {
    surfaceRef.current = view
    readyView.setSurface(view === null ? null : { injectJavaScript: (script) => view.injectJavaScript(script) })
  }, [])
  /** The connection is the page's, whoever has the page now, so what it asks for it is not for a camera page to answer. */
  const isOfItsConnection = (raw: string): boolean => {
    const ticketAsked = parseTicketRequest(raw)
    if (ticketAsked !== null) {
      void answerTicketRequest(ticketAsked, controller.getSystem(), (answer) =>
        surfaceRef.current?.injectJavaScript(ticketAnswerScript(answer)),
      )
      return true
    }
    const channelAsked = parseChannelRequest(raw)
    if (channelAsked === null) {
      const word = parseHubWord(raw)
      if (word !== null) useHubWordStore.getState().heard(word.features)
      return word !== null
    }
    void answerChannelRequest(channelAsked, controller.getSystem(), (answer) =>
      surfaceRef.current?.injectJavaScript(channelAnswerScript(answer)),
    )
    return true
  }
  if (source === null) return null
  const black = { backgroundColor: colors.mediaBlack }
  const ended = (): void => readyView.pageEnded()
  // One chain of parents, whoever has the page: only styles change, so the page is never loaded again.
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="ready-live-view"
      style={[StyleSheet.absoluteFill, styles.window, { opacity: shown ? 1 : 0 }]}
    >
      <Animated.View
        style={
          placement === null
            ? styles.parked
            : [placement.box, placement.at === null ? null : [styles.placed, placement.at]]
        }
      >
        <View style={styles.clip}>
          <View style={placement === null ? styles.fill : placement.cover}>
            <Animated.View style={[styles.fill, placement?.zoom]}>
              <View style={[styles.clip, black]}>
                <WebView
                  ref={hold}
                  source={source}
                  {...(readAccessUri === null ? {} : { allowingReadAccessToURL: readAccessUri })}
                  originWhitelist={['*']}
                  {...confinement}
                  injectedJavaScriptBeforeContentLoaded={BOOT_SCRIPT}
                  onMessage={(event) => {
                    reportEmbedAlive()
                    if (!isOfItsConnection(event.nativeEvent.data)) readyView.hear(event.nativeEvent.data)
                  }}
                  onError={reportLoadFailure}
                  onHttpError={reportLoadFailure}
                  onContentProcessDidTerminate={ended}
                  onRenderProcessGone={ended}
                  allowsInlineMediaPlayback
                  mediaPlaybackRequiresUserAction={false}
                  allowsPictureInPictureMediaPlayback
                  {...captureGrant}
                  style={[styles.fill, black]}
                  containerStyle={[styles.fill, black]}
                />
              </View>
            </Animated.View>
          </View>
        </View>
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  window: { overflow: 'hidden' },
  parked: { width: '100%', aspectRatio: 16 / 9 },
  placed: { position: 'absolute' },
  clip: { flex: 1, overflow: 'hidden' },
  fill: { flex: 1 },
})
