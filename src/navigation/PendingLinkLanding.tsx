/**
 * PendingLinkLanding — where the signed-in index sends the person: the link the cold start was OPENING, else
 * the cameras.
 *
 * The index renders and mounts this more than once before the link's route is up (the server provider settles
 * after the first render), so the link is handed out here and spent by `PendingLinkSpent` once the connected
 * subtree is mounted behind it. Taking it in the first render lost it, and the next one redirected to the cameras: a cold
 * `/apps/<id>` or `/settings` page load ended on `/cameras`.
 */
import React, { useEffect } from 'react'
import { Redirect, type Href } from 'expo-router'

import { useAppStore } from '../apps/app-store.js'
import { clearPendingDeepLink, discardPendingDeepLink, handOutPendingDeepLink, wasHandedOut as handOutState } from './pending-deep-link.js'

/** Replays the link into the app store once the gate redirected to it, so a restored framed app cannot hide the route (planning#1013). */
function ReplayedLink({ href }: { readonly href: string }): null {
  useEffect(() => {
    useAppStore.getState().replayIncomingLink(href)
  }, [href])
  return null
}

export function PendingLinkLanding(): React.JSX.Element {
  const pending = handOutPendingDeepLink()
  if (pending === null) return <Redirect href="/cameras" />
  // Documented type boundary: the stash holds a runtime URL that `isStashableDeepLink` constrained to this app's
  // route families; expo-router's Href is a template-literal union no runtime string can satisfy structurally.
  return (
    <>
      <ReplayedLink href={pending} />
      <Redirect href={pending as Href} />
    </>
  )
}

/** How long a connected mount that came BEFORE the hand-out waits for the gate's redirect to unmount it. */
export const STALE_STASH_MS = 1500

/**
 * Mounted inside the connected subtree. After the hand-out it spends the link (it is on screen). Before it, the gate
 * rendered connected once ahead of its own redirect, which unmounts this at once; a mount that is still there after
 * `STALE_STASH_MS` means no redirect is coming, so the stash is stale and is dropped.
 */
export function PendingLinkSpent(): null {
  useEffect(() => {
    if (handOutState()) {
      clearPendingDeepLink()
      return undefined
    }
    const timer = setTimeout(discardPendingDeepLink, STALE_STASH_MS)
    return () => clearTimeout(timer)
  }, [])
  return null
}
