/** How React feeds the touch census of planning#1777 (`touch-census.ts`). Nothing on the web. */
import { useEffect } from 'react'
import { Platform } from 'react-native'
import { useSegments } from 'expo-router'

import { noteTopScreen, openCameraVisit } from './touch-census.js'

/** The camera page: one visit per camera on screen. */
export function useCameraTouchCensus(deviceId: number): void {
  useEffect(() => {
    if (Platform.OS === 'web') return undefined
    return openCameraVisit(deviceId)
  }, [deviceId])
}

/** At the root layout: the route pattern of the screen on top, never its path (a path can carry names). */
export function TopScreenCensus(): null {
  const pattern = `/${useSegments().join('/')}`
  useEffect(() => {
    if (Platform.OS !== 'web') noteTopScreen(pattern)
  }, [pattern])
  return null
}
