/**
 * KitPhotoHost — draws what the photo desk asks for (`kit-photo-desk.ts`), mounted once in the shell's overlays: the page
 * that draws a photo anew, out of sight and only while there is one, and the screen of the camera.
 *
 * It also ends the photos a browser holds in memory with the person: they are forgotten when somebody else is signed in,
 * and when nobody is. On a phone the folder goes with the person (`kit-files-keeper.ts`).
 */
import React, { useCallback, useEffect, useSyncExternalStore } from 'react'
import { StyleSheet, View } from 'react-native'

import shrinkPageAsset from '../../assets/photos/shrink-page.html'
import { useServer } from '../app/ServerProvider.js'
import { LockedPage } from '../components/locked-page/LockedPage.js'
import type { LockedPageBroken, LockedPagePort } from '../components/locked-page/locked-page-props.js'
import { useMe } from '../data/use-me.js'
import { log } from '../lib/logger.js'
import { useTheme } from '../theme/theme-provider.js'
import { photoDesk, type PhotoDesk } from './kit-photo-desk.js'
import { KitPhotoCapture } from './KitPhotoCapture.js'
import { kitPhotoStoreOf } from './kit-photos.js'

function ShrinkPage({ desk, page }: { readonly desk: PhotoDesk; readonly page: number }): React.JSX.Element {
  const { colors } = useTheme()
  const onPort = useCallback((port: LockedPagePort | null) => desk.setPort(page, port), [desk, page])
  const onMessage = useCallback((raw: unknown) => desk.hear(page, raw), [desk, page])
  const onBroken = useCallback(
    (detail: string, why: LockedPageBroken) => {
      // i18n-ok: a diagnostic log line, never shown to a person
      log.warn('kit-photo', 'The page that shrinks photos ended', { detail })
      desk.broken(page, why)
    },
    [desk, page],
  )
  return (
    <View style={styles.hidden} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      <LockedPage asset={shrinkPageAsset} title="" onPort={onPort} onMessage={onMessage} onBroken={onBroken} background={colors.background} testID="kit-photo-shrink" />
    </View>
  )
}

export function KitPhotoHost({ desk = photoDesk }: { readonly desk?: PhotoDesk }): React.JSX.Element {
  useEffect(() => {
    desk.setHost(true)
    return () => desk.setHost(false)
  }, [desk])
  const { server } = useServer()
  const { data: me } = useMe()
  const serverId = server?.id ?? null
  const userId = me?.id ?? null
  useEffect(() => {
    kitPhotoStoreOf(serverId !== null && userId !== null ? { serverId, userId } : null, '')
    return () => void kitPhotoStoreOf(null, '')
  }, [serverId, userId])
  const { page, capture } = useSyncExternalStore(desk.subscribe, desk.view, desk.view)
  return (
    <>
      {page === null ? null : <ShrinkPage key={page} desk={desk} page={page} />}
      {capture === null ? null : <KitPhotoCapture key={capture} onDone={(result) => desk.captured(capture, result)} />}
    </>
  )
}

const styles = StyleSheet.create({
  // Drawn, so that the system lets its script run, but a point of nothing.
  hidden: { position: 'absolute', left: 0, bottom: 0, width: 1, height: 1, opacity: 0 },
})
