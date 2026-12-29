/**
 * AwaitLivePlane: a wall opens once the hub said whether it offers its live connection (planning#1368). A wall is often
 * the first thing the app shows, before that word, and stays open for days: opened on WebRTC, it would stay there. The
 * wait is some tenths of a second, and `LIVE_PLANE_WAIT_MS` at most. With WebRTC chosen there is none.
 */
import { type ReactElement, type ReactNode, useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { LIVE_PLANE_WAIT_MS, useLivePlaneStore } from '../connection/live-plane/live-plane.js'
import { useDeviceSettingsStore } from '../store/device-settings-store.js'
import { useTheme } from '../theme/theme-provider.js'

export function AwaitLivePlane({ children }: { readonly children: ReactNode }): ReactElement {
  const { colors } = useTheme()
  const isKnown = useLivePlaneStore((s) => s.plane !== 'unknown')
  const isWebrtc = useDeviceSettingsStore((s) => s.settings.liveProtocol !== 'hub')
  const [isOpen, setOpen] = useState(isKnown || isWebrtc)
  // An open wall stays open, whatever is forgotten or chosen after that.
  if (!isOpen && (isKnown || isWebrtc)) setOpen(true)

  useEffect(() => {
    if (isOpen) return undefined
    const timer = setTimeout(() => setOpen(true), LIVE_PLANE_WAIT_MS)
    return () => clearTimeout(timer)
  }, [isOpen])

  return isOpen ? <>{children}</> : <View style={[styles.wall, { backgroundColor: colors.mediaBlack }]} />
}

const styles = StyleSheet.create({ wall: { flex: 1 } })
