/**
 * AwaitLivePlane: a view opens once the hub said whether it offers its live connection (planning#1368). A wall is often
 * the first thing the app shows, and a camera is, by a direct link: before that word. A view opened on WebRTC stays
 * there, so it waits: some tenths of a second, and `LIVE_PLANE_WAIT_MS` at most. With WebRTC chosen there is none.
 */
import { type ReactElement, type ReactNode, useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { LIVE_PLANE_WAIT_MS, useLivePlaneStore } from '../connection/live-plane/live-plane.js'
import { useDeviceSettingsStore } from '../store/device-settings-store.js'
import { useTheme } from '../theme/theme-provider.js'

interface AwaitLivePlaneProps {
  readonly children: ReactNode
  /** What the view draws until then, over black. */
  readonly meanwhile?: ReactNode
}

export function AwaitLivePlane({ children, meanwhile }: AwaitLivePlaneProps): ReactElement {
  const { colors } = useTheme()
  const isKnown = useLivePlaneStore((s) => s.plane !== 'unknown')
  const isWebrtc = useDeviceSettingsStore((s) => s.settings.liveProtocol !== 'hub')
  const [isOpen, setOpen] = useState(isKnown || isWebrtc)
  // An open view stays open, whatever is forgotten or chosen after that.
  if (!isOpen && (isKnown || isWebrtc)) setOpen(true)

  useEffect(() => {
    if (isOpen) return undefined
    const timer = setTimeout(() => setOpen(true), LIVE_PLANE_WAIT_MS)
    return () => clearTimeout(timer)
  }, [isOpen])

  if (isOpen) return <>{children}</>
  return <View style={[styles.view, { backgroundColor: colors.mediaBlack }]}>{meanwhile}</View>
}

const styles = StyleSheet.create({ view: { flex: 1, overflow: 'hidden' } })
