/**
 * Keeps the camera the person has not closed (`last-camera.ts`), for the Cameras entry of the bar. Mounted once, in
 * `app/(app)/_layout.tsx`. Where the app OPENS is not decided here: that is `apps/viewer-section.ts`.
 */
import { useEffect } from 'react'
import { usePathname } from 'expo-router'

import { useLastCameraStore } from '../store/last-camera-store.js'

/** Gated on `hydrated`: a write before the stored value is read would be a write over something nobody has seen. */
export function LastCameraWatcher(): null {
  const pathname = usePathname()
  const note = useLastCameraStore((s) => s.note)
  const hydrated = useLastCameraStore((s) => s.hydrated)

  useEffect(() => {
    if (!hydrated) return
    note(pathname)
  }, [pathname, note, hydrated])

  return null
}
