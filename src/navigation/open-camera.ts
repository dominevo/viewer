/**
 * open-camera — how the shell opens the screen of a camera from outside it: an app through the kit, or the device page.
 *
 * The one place where the shell steps into Cameras, so that it stays one when Cameras is an app of its own (planning#909).
 * It notes the press the live player is measured from, and, when an app is drawn over the Viewer, begins the visit that
 * brings the camera's screen in front of it.
 */
import { router } from 'expo-router'

import { useAppStore } from '../apps/app-store.js'
import { noteLiveOpen, type LiveOpenOrigin } from '../live/live-open-intent.js'
import { cameraRoute } from './last-camera.js'

function announce(deviceId: number, origin: LiveOpenOrigin, appId: string | null): void {
  noteLiveOpen(deviceId, origin)
  if (appId !== null) useAppStore.getState().beginViewerVisit(appId)
}

/** An app asks for a camera; `query` is what follows the route (`?at=…`). */
export function openCameraFromApp(deviceId: number, appId: string | null, query: string): void {
  announce(deviceId, 'app', appId)
  router.push(`${cameraRoute(deviceId)}${query}`)
}

/**
 * The camera's own device page asks for its screen. It takes the page's place, and a camera screen that is already under
 * the page is gone back to: there are never two of them, nor two players.
 */
export function openCameraFromDevicePage(deviceId: number): void {
  announce(deviceId, 'device', useAppStore.getState().active.appId)
  router.dismissTo(cameraRoute(deviceId))
}
