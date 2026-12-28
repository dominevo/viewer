/**
 * useKitOpenDevice — opens the page of a device, by id (host API 34, planning#1691). A sibling of `useKitOpenHostScreen`:
 * an app names the device, the shell picks the page, and no route crosses the kit.
 *
 * The id is looked up in the device list the hub gave this person, which is read only while an app that uses this hook is
 * mounted. A list read before is an answer, also while it is read again; a read that failed is not.
 */
import { router } from 'expo-router'
import { useCallback, useContext, useLayoutEffect, useRef } from 'react'

import { useDeviceCatalogue } from '../accessories/use-device-catalogue.js'
import { useAppStore } from '../apps/app-store.js'
import { noteLiveOpen } from '../live/live-open-intent.js'
import { log } from '../lib/logger.js'
import { cameraRoute } from '../navigation/last-camera.js'
import { atParam, type ViewedInstant } from '../recording/viewed-instant.js'
import { deviceRoute } from '../remote/device-route.js'
import { KitFrameContext } from './kit-frame.js'

/** `pending`: not now: the device list has not answered yet, or the app is not the one on screen. `unavailable`: it answered, and this person has no such device. */
export type KitOpenDeviceResult = 'opened' | 'pending' | 'unavailable'

export interface KitOpenDeviceOptions {
  /** A camera only: the recorded moment to open it at (epoch ms). */
  readonly atMs?: number
}

export type KitOpenDevice = (deviceId: number, options?: KitOpenDeviceOptions) => KitOpenDeviceResult

const CAMERA_TYPE = 'camera'

function instantOf(atMs: number | undefined): ViewedInstant {
  return atMs !== undefined && Number.isFinite(atMs) && atMs > 0 ? { kind: 'at', atMs } : { kind: 'live' }
}

export function useKitOpenDevice(): KitOpenDevice {
  const { appId, visible } = useContext(KitFrameContext)
  // Read when it is called: an app may hold a function of an earlier render.
  const shown = useRef(visible)
  useLayoutEffect(() => {
    shown.current = visible
  }, [visible])
  const { data: devices, isStale, refetch } = useDeviceCatalogue(true)
  return useCallback(
    (deviceId, options) => {
      if (!Number.isSafeInteger(deviceId) || deviceId <= 0) return 'unavailable'
      if (!shown.current) {
        // An app in the background must not take the screen from the one the person is looking at.
        log.info('plugin', 'a hidden app asked for the page of a device: not opened', { tags: { deviceId }, app: appId })
        return 'pending'
      }
      const device = devices?.find((candidate) => candidate.id === deviceId)
      if (device === undefined) {
        // Nothing reads the list again by itself while the app stays open: a press that found nothing asks for the next one.
        if (devices === undefined || isStale) void refetch({ cancelRefetch: false })
        return devices === undefined ? 'pending' : 'unavailable'
      }
      if (device.type === CAMERA_TYPE) {
        noteLiveOpen(deviceId, 'app')
        // The camera page is a screen of the Viewer, under the frame. A device's sheet is drawn over it.
        if (appId !== null) useAppStore.getState().beginViewerVisit(appId)
        router.push(`${cameraRoute(deviceId)}${atParam(instantOf(options?.atMs))}`)
      } else {
        router.push(deviceRoute(deviceId, device.name, device.type))
      }
      return 'opened'
    },
    [appId, devices, isStale, refetch],
  )
}
