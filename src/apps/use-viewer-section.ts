/** The Viewer reopens on the entry of its bottom bar the person left (`viewer-section.ts`), once per launch, and it is followed from there. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter, type Href } from 'expo-router'

import { useProvedOpening } from '../plugins/restore-guard.js'
import { isAdminFrame } from '../shell/admin-frame.js'
import { useLastCameraStore } from '../store/last-camera-store.js'
import type { PlaceSession } from './place-memory.js'
import { usePlaceSession } from './use-place-session.js'
import { isFrontDoor, launchSection, viewerHome, viewerSectionAt } from './viewer-section.js'

export interface ViewerSectionInput {
  /** It is known that no app with a route of its own opens in this launch. */
  readonly noNativeApp: boolean
  /** A framed app covers the Viewer. */
  readonly covered: boolean
}

export function useViewerSection({ noNativeApp, covered }: ViewerSectionInput): void {
  const router = useRouter()
  const pathname = usePathname()
  const lastCamera = useLastCameraStore((s) => s.launch)
  const places = usePlaceSession()
  const memory = useMemo(() => places?.viewer(), [places])
  const [read, setRead] = useState<PlaceSession | null>(null)
  const [decided, setDecided] = useState(false)
  const [restored, setRestored] = useState(false)
  /** The section being opened, until the route is there. */
  const pending = useRef<string | null>(null)
  // The admin UI frames the cameras alone, in the browser storage of the full viewer: it neither reads nor writes there.
  const on = !isAdminFrame()

  useEffect(() => {
    let current = true
    void places?.ready().then(() => {
      if (current) setRead(places)
    })
    return () => {
      current = false
    }
  }, [places])

  useEffect(() => {
    if (!on || decided || memory === undefined) return
    const plan = launchSection({ pathname, ready: read === places, noNativeApp, covered, lastCamera, home: () => viewerHome(memory.recall()) })
    if (plan.kind === 'wait') return
    setDecided(true)
    if (plan.kind === 'stay') return
    pending.current = plan.route
    setRestored(true)
    // Documented type boundary: `viewerHome` answers a segment of `navItems`; expo-router's Href is a template-literal
    // union no runtime string can satisfy structurally.
    router.replace(plan.route as Href)
  }, [on, decided, memory, read, places, pathname, noNativeApp, covered, lastCamera, router])

  useEffect(() => {
    if (!on || !decided || covered) return
    if (pending.current !== null && isFrontDoor(pathname)) return
    pending.current = null
    const section = viewerSectionAt(pathname)
    if (section !== null) memory?.remember(section)
  }, [on, decided, covered, pathname, memory])

  useProvedOpening(memory, restored)
}
