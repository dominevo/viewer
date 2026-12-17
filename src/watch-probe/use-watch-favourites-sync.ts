import { useEffect } from 'react'
import { Platform } from 'react-native'
import { useCameraFavouritesStore } from '../store/camera-favourites-store.js'
import { createWatchFavouritesSync } from './watch-favourites-sync.js'

/**
 * Keeps the Apple Watch's favourites and the phone's one list (planning#1242 S2). Mounted once in the authenticated
 * shell: the watch's edits arrive whenever the phone app runs, so this must not wait for a settings sheet. iOS only;
 * where the native kit is absent every call does nothing.
 */
export function useWatchFavouritesSync(): void {
  useEffect(() => {
    if (Platform.OS !== 'ios') return undefined
    let cancelled = false
    let unsubscribeResults: (() => void) | undefined
    let unsubscribeStore: (() => void) | undefined
    void import('dominevo-push-kit').then(async (kit) => {
      if (cancelled || !kit.isWatchProbeAvailable) return
      const sync = createWatchFavouritesSync({
        ids: () => useCameraFavouritesStore.getState().ids,
        setMember: (deviceId, on) => useCameraFavouritesStore.getState().setMember(deviceId, on),
        send: (ids, applied) => kit.sendWatchFavourites(ids, applied),
      })
      await kit.activateWatchProbe()
      if (cancelled) return
      unsubscribeResults = kit.subscribeWatchProbeResults((body) => void sync.receive(body))
      await useCameraFavouritesStore.getState().hydrate()
      if (cancelled) return
      unsubscribeStore = useCameraFavouritesStore.subscribe((state, previous) => {
        if (state.ids !== previous.ids) sync.push()
      })
      sync.push()
    })
    return () => {
      cancelled = true
      unsubscribeResults?.()
      unsubscribeStore?.()
    }
  }, [])
}
