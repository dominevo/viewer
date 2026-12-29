/**
 * AppFrames — the framed apps of the shell: a hub web app in a frame, a plugin app (and the one plugin frame an app asked
 * to keep), as a layer of the active-app base screen (`app/(app)/(active-app)/_layout.tsx`), drawn over the Viewer.
 *
 * It sits in the navigator's slot, BELOW the shell's bars: the web strip (or nothing, for a plugin that asked for the whole
 * window) is the frame's own layout, so the layer starts where the strip ends and needs no offset of its own.
 *
 * Paint order: the layer is in the slot, so the shell overlays (`OnDemandPlayerPlace`, `DeviceCardSheetHost`) are drawn over a
 * framed app too — a floating player or a device sheet shows over a plugin or web app. That is intended.
 */
import React, { lazy, Suspense, useEffect } from 'react'
import { ActivityIndicator, StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { useServer } from '../app/ServerProvider.js'
import { useAppCatalog } from '../data/use-apps.js'
import { useTheme } from '../theme/theme-provider.js'
import { findApp, hubAnswer, isWebApp } from './app-catalog.js'
import { useAppStore } from './app-store.js'
import { useFrameShown } from './use-frame-shown.js'
import { useViewerVisited, useViewerVisitEnd } from './use-viewer-visit.js'
import { EmbeddedApp } from './EmbeddedApp.js'
import { useKeptFrame } from './use-kept-frame.js'

// A plugin app is the only reason the host module set (video, navigation, …) is evaluated: load it on first use.
const PluginAppFrame = lazy(async () => ({ default: (await import('../plugins/PluginAppFrame.js')).PluginAppFrame }))

export function AppFrames(): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const { server } = useServer()
  const { catalog } = useAppCatalog()
  const activeId = useAppStore((s) => s.active.appId)
  const entryPath = useAppStore((s) => s.entryPath)
  const launchSeq = useAppStore((s) => s.launchSeq)
  const serverId = server?.id ?? null

  // A page of the shell (General settings, a server's Settings) is a screen of the shell stack above this one: the frame
  // stays mounted AND drawn under it, and only stops answering Back, which the page on top owns.
  const focused = useFrameShown()
  // A page of the Viewer opened over the app: a screen below this layer, so the frame, web or plugin, steps aside, still
  // mounted (planning#1691).
  const visited = useViewerVisited()
  useViewerVisitEnd()
  const info = activeId === null ? null : findApp(catalog, activeId)
  const plugin = info !== null && info.app.entry.kind === 'rn-plugin' ? { ...info, app: { ...info.app, entry: info.app.entry } } : null
  // One plugin frame an app asked to keep stays mounted, hidden, behind the app on screen (`use-kept-frame.ts`).
  const freshEntry = entryPath !== null && entryPath !== '/'
  const { slot, release: releaseKept } = useKeptFrame(activeId, freshEntry, serverId)
  const keptInfo = slot.kept === null || slot.kept === activeId ? null : findApp(catalog, slot.kept)
  const keptPlugin = keptInfo !== null && keptInfo.app.entry.kind === 'rn-plugin' ? { ...keptInfo, app: { ...keptInfo.app, entry: keptInfo.app.entry } } : null
  // The kept frame first, the visible one after it: the visible frame draws over it.
  const pluginFrames = [
    ...(keptPlugin === null ? [] : [{ info: keptPlugin, kept: true }]),
    ...(plugin === null ? [] : [{ info: plugin, kept: false }]),
  ]
  const hub = hubAnswer(catalog)
  useEffect(() => {
    if (slot.kept !== null && hub.status === 'answered' && keptPlugin === null && slot.kept !== activeId) releaseKept()
  }, [slot.kept, hub.status, keptPlugin, activeId, releaseKept])
  const framed = plugin === null && isWebApp(info)


  return (
    <>
      {framed ? (
        <View
          style={visited ? [styles.overlay, styles.keptHidden] : [styles.overlay, { backgroundColor: colors.background }]}
          pointerEvents={visited ? 'none' : 'auto'}
          testID="app-host-frame"
        >
          <EmbeddedApp key={info.app.id} info={info} title={t(info.app.label.key, { defaultValue: info.app.label.fallback })} />
        </View>
      ) : null}
      {pluginFrames.map(({ info: frame, kept }) => (
        <View
          key={`${frame.app.id}:${String(slot.epoch)}`}
          style={kept || visited ? [styles.overlay, styles.keptHidden] : [styles.overlay, { backgroundColor: colors.background }]}
          pointerEvents={kept || visited ? 'none' : 'auto'}
          testID={kept ? 'app-host-plugin-kept' : 'app-host-plugin'}
        >
          <Suspense fallback={kept ? null : <ActivityIndicator color={colors.primary} />}>
            <PluginAppFrame
              info={frame}
              visible={!kept && focused}
              {...(!kept ? { initialPath: entryPath ?? '/', launchSeq } : {})}
              title={t(frame.app.label.key, { defaultValue: frame.app.label.fallback })}
            />
          </Suspense>
        </View>
      ))}
    </>
  )
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, zIndex: 40 },
  keptHidden: { display: 'none' },
})
