/**
 * ShellLayout — the app shell around the whole authenticated app: the thin rail on a tablet and a
 * desktop window, the content beside it, and the one shell sheet the avatar opens. The content
 * box is the positioned parent the on-demand player and the framed app overlay are placed in, so
 * both start where the rail ends.
 */
import React from 'react'
import { StyleSheet, View } from 'react-native'

import { useAppStore } from './app-store.js'
import { isAdminFrame } from '../shell/admin-frame.js'
import { ShellFrame } from '../shell/ShellFrame.js'
import { AppInfoSheet } from './AppInfoSheet.js'
import { EditAppsSheet } from './EditAppsSheet.js'
import { ShellRail } from './ShellRail.js'
import { ShellSheet } from './ShellSheet.js'
import { useShellRailShown } from './use-shell.js'

export interface ShellLayoutProps {
  /** The navigator. */
  readonly children: React.ReactNode
  /** Layers over the whole content box (after the frame in paint order). */
  readonly overlays?: React.ReactNode
}

export function ShellLayout({ children, overlays }: ShellLayoutProps): React.JSX.Element {
  const railShown = useShellRailShown()
  const sheet = useAppStore((s) => s.shellSheet)
  return (
    <View style={styles.root}>
      {railShown ? <ShellRail /> : null}
      <View style={styles.content}>
        <ShellFrame overlays={overlays}>{children}</ShellFrame>
      </View>
      {sheet !== null && !isAdminFrame() ? <ShellSheet kind={sheet} /> : null}
      <AppInfoSheet />
      {isAdminFrame() ? null : <EditAppsSheet />}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row' },
  content: { flex: 1, minWidth: 0, minHeight: 0 },
})
