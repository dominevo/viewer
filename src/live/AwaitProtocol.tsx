/**
 * AwaitProtocol: a view opens once this device's settings are read, because the live protocol is one of them and an open
 * view never changes it (planning#1368). The app reads them before its first screen (`prefs-warmup.ts`), so only a view
 * that is that first screen, as from a notification, can wait here, and only for a read of the local storage.
 */
import type { ReactElement, ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'

import { useDeviceSettingsStore } from '../store/device-settings-store.js'
import { useTheme } from '../theme/theme-provider.js'

interface AwaitProtocolProps {
  readonly children: ReactNode
  /** What the view draws until then, over black. */
  readonly meanwhile?: ReactNode
}

export function AwaitProtocol({ children, meanwhile }: AwaitProtocolProps): ReactElement {
  const { colors } = useTheme()
  const isReading = useDeviceSettingsStore((s) => s.isReading)
  if (!isReading) return <>{children}</>
  return <View style={[styles.view, { backgroundColor: colors.mediaBlack }]}>{meanwhile}</View>
}

const styles = StyleSheet.create({ view: { flex: 1, overflow: 'hidden' } })
