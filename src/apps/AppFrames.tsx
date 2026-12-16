/**
 * AppFrames — the framed apps of the shell: a hub web app in a frame, a plugin app (and the one plugin frame an app asked
 * to keep), as a layer of the active-app base screen (`app/(app)/(active-app)/_layout.tsx`), drawn over the Viewer.
 *
 * It sits in the navigator's slot, BELOW the shell's bars: the web strip (or nothing, for a plugin that asked for the whole
 * window) is the frame's own layout, so the layer starts where the strip ends and needs no offset of its own.
 */
import React, { lazy, Suspense, useEffect } from 'react'
import { ActivityIndicator, StyleSheet, View } from 'react-native'
import { usePathname } from 'expo-router'
import { useTranslation } from 'react-i18next'

import { useServer } from '../app/ServerProvider.js'
import { useAppCatalog } from '../data/use-apps.js'
import { useTheme } from '../theme/theme-provider.js'
import { findApp, isWebApp } from './app-catalog.js'
import { useAppStore } from './app-store.js'
import { isShellScreenPath } from './native-route.js'
import { EmbeddedApp } from './EmbeddedApp.js'
import { useKeptFrame } from './use-kept-frame.js'

// A plugin app is the only reason the host module set (video, navigation, …) is evaluated: load it on first use.
const PluginAppFrame = lazy(async () => ({ default: (await import('../plugins/PluginAppFrame.js')).PluginAppFrame }))

export function AppFrames(): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const { server } = useServer()
  const pathname = usePathname()
  const { catalog } = useAppCatalog()
  const activeId = useAppStore((s) => s.active.appId)
  const entryPath = useAppStore((s) => s.entryPath)
  const serverId = server?.id ?? null

  // A shell page (General settings, a server's Settings) is drawn over the framed app: the app stays mounted, hidden.
  const overShell = isShellScreenPath(pathname)
  const info = activeId === null ? null : findApp(catalog, activeId)
  const plugin = info !== null && info.app.entry.kind === 'rn-plugin' ? { ...info, app: { ...info.app, entry: info.app.entry } } : null
  // One plugin frame an app asked to keep stays mounted, hidden, behind the app on screen (`use-kept-frame.ts`).
  const freshEntry = entryPath !== null && entryPath !== '/'
  const { slot, release: releaseKept } = useKeptFrame(activeId, freshEntry, serverId)
  const keptInfo = slot.kept === null || slot.kept === activeId ? null : findApp(catalog, slot.kept)
  const keptPlugin = keptInfo !== null && keptInfo.app.entry.kind === 'rn-plugin' ? { ...keptInfo, app: { ...keptInfo.app, entry: keptInfo.app.entry } } : null
  // The kept frame first, the visible one after it: the visible frame draws over it.
  const pluginFrames = [
    ...(keptPlugin === null ? [] : [{ info: keptPlugin, visible: false }]),
    ...(plugin === null ? [] : [{ info: plugin, visible: !overShell }]),
  ]
  useEffect(() => {
    if (slot.kept !== null && catalog.status === 'answered' && keptPlugin === null && slot.kept !== activeId) releaseKept()
  }, [slot.kept, catalog.status, keptPlugin, activeId, releaseKept])
  const framed = plugin === null && isWebApp(info)


  return (
    <>
      {framed ? (
        <View style={[styles.overlay, { backgroundColor: colors.background }, overShell ? styles.keptHidden : null]}
          pointerEvents={overShell ? 'none' : 'auto'}
          testID="app-host-frame">
          <EmbeddedApp key={info.app.id} info={info} title={t(info.app.label.key, { defaultValue: info.app.label.fallback })} />
        </View>
      ) : null}
      {pluginFrames.map(({ info: frame, visible }) => (
        <View
          key={`${frame.app.id}:${String(slot.epoch)}`}
          style={visible ? [styles.overlay, { backgroundColor: colors.background }] : [styles.overlay, styles.keptHidden]}
          pointerEvents={visible ? 'auto' : 'none'}
          testID={visible ? 'app-host-plugin' : 'app-host-plugin-kept'}
        >
          <Suspense fallback={visible ? <ActivityIndicator color={colors.primary} /> : null}>
            <PluginAppFrame
              info={frame}
              visible={visible}
              {...(visible ? { initialPath: entryPath ?? '/' } : {})}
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
