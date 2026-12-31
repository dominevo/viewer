// i18n-ok-file: sample fixture text of the design gallery (planning#1208); never shown to an operator
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { SPACING } from '../../theme/tokens.js'
import { RemoteNotice } from '../../components/remote/RemoteNotice.js'
import { RemotePadView } from '../../components/remote/RemotePadView.js'
import { REMOTE_SHEET_MAX_WIDTH } from '../../components/remote/RemoteKeyPad.js'
import type { RemoteLayout } from '../../components/remote/remote-layout.js'
import type { GalleryEntry } from '../gallery-types.js'

const at = (row: number, col: number, rowSpan = 1, colSpan = 1) => ({ row, col, rowSpan, colSpan })
const LAYOUT: RemoteLayout = {
  columns: 4,
  rows: 5,
  buttons: [
    { id: 'pw', ...at(0, 0), role: 'power', icon: 'power', tone: 'danger', shape: 'round' },
    { id: 'src', ...at(0, 1, 1, 3), role: 'source_select' },
    { id: 'up', ...at(1, 1), role: 'up', icon: 'chevron-up', shape: 'round' },
    { id: 'lf', ...at(2, 0), role: 'left', icon: 'chevron-left', shape: 'round' },
    { id: 'ok', ...at(2, 1), role: 'ok', label: 'OK', shape: 'round', tone: 'accent' },
    { id: 'rt', ...at(2, 2), role: 'right', icon: 'chevron-right', shape: 'round' },
    { id: 'dn', ...at(3, 1), role: 'down', icon: 'chevron-down', shape: 'round' },
    { id: 'vu', ...at(1, 3), role: 'volume_up', icon: 'plus', shape: 'round' },
    { id: 'vd', ...at(2, 3), role: 'volume_down', icon: 'minus', shape: 'round' },
    { id: 'mu', ...at(3, 3), role: 'mute', icon: 'volume-x' },
    { id: 'rd', ...at(4, 0), role: 'custom:red', label: 'Red' },
  ],
  groups: [
    { id: 'dpad', frame: 'dpad', ...at(1, 0, 3, 3) },
    { id: 'vol', frame: 'rocker-v', ...at(1, 3, 2, 1) },
  ],
}
const BOUND: ReadonlySet<string> = new Set(['power', 'up', 'left', 'ok', 'right', 'down', 'volume_up', 'volume_down', 'custom:red'])
const noop = (): void => undefined

/** The layout the hub derives for a television with no template, as it answers it. */
const derived = (roles: readonly string[]): RemoteLayout => {
  const cell = (id: string, role: string, row: number, col: number, more: Partial<RemoteLayout['buttons'][number]> = {}) => ({ id, role, ...at(row, col), ...more })
  const all = [
    cell('power-power', 'power', 0, 0, { icon: 'power', tone: 'danger' }),
    cell('dpad-up', 'up', 1, 1, { icon: 'chevron-up' }),
    cell('dpad-left', 'left', 2, 0, { icon: 'chevron-left' }),
    cell('dpad-ok', 'ok', 2, 1),
    cell('dpad-right', 'right', 2, 2, { icon: 'chevron-right' }),
    cell('dpad-down', 'down', 3, 1, { icon: 'chevron-down' }),
    cell('rocker-volume-v-up', 'volume_up', 1, 3, { icon: 'plus' }),
    cell('rocker-volume-v-down', 'volume_down', 2, 3, { icon: 'minus' }),
    cell('rocker-channel-v-up', 'channel_up', 1, 4, { icon: 'chevron-up' }),
    cell('rocker-channel-v-down', 'channel_down', 2, 4, { icon: 'chevron-down' }),
    cell('back-home-menu-back', 'back', 4, 0),
    cell('back-home-menu-home', 'home', 4, 1),
    cell('back-home-menu-menu', 'menu', 4, 2),
    cell('media-transport-pause', 'pause', 5, 2, { icon: 'pause' }),
  ]
  return { columns: 6, rows: 6, buttons: all.filter((button) => roles.includes(button.role)), groups: [] }
}
const TV = ['power', 'up', 'down', 'left', 'right', 'ok', 'back', 'home', 'menu', 'pause', 'volume_up', 'volume_down', 'channel_up', 'channel_down']
const FEW = ['up', 'down', 'ok', 'home', 'volume_up', 'volume_down']

/** `width` is the box the app gives: a sheet on a phone, or a dashboard tile. */
function defaultPad(roles: readonly string[], width: number, extra: { readonly height?: number; readonly hidePower?: boolean } = {}): React.ReactNode {
  return (
    <View style={[styles.box, { width }]}>
      <RemotePadView layout={derived(roles)} empty={null} failureText={null} bound={new Set(roles)} onPress={() => Promise.resolve(false)} {...extra} />
    </View>
  )
}

function keys(failureText: string | null): React.ReactNode {
  return (
    <View style={styles.pad}>
      <RemotePadView
        layout={LAYOUT}
        empty={null}
        failureText={failureText}
        bound={BOUND}
        maxWidth={REMOTE_SHEET_MAX_WIDTH}
        sources={[{ kind: 'sequence', id: 'hdmi-1', name: 'HDMI 1', steps: ['ok'] }]}
        currentSource="HDMI 1"
        onSelectSource={noop}
        onPress={() => Promise.resolve(false)}
      />
    </View>
  )
}

function notice(status: React.ComponentProps<typeof RemoteNotice>['status']): React.ReactNode {
  return (
    <View style={styles.pad}>
      <RemoteNotice status={status} onRetry={noop} />
    </View>
  )
}

const VIEW = 'src/components/remote/RemotePadView.tsx'
const NOTICE = 'src/components/remote/RemoteNotice.tsx'

export const REMOTE_ENTRIES: readonly GalleryEntry[] = [
  { file: VIEW, component: 'RemotePadView', variant: 'keys', state: 'default', render: () => keys(null) },
  { file: VIEW, component: 'RemotePadView', variant: 'keys', state: 'refused', render: () => keys('That button has no command yet.') },
  { file: VIEW, component: 'RemotePadView', variant: 'default-pad', state: 'sheet', render: () => defaultPad(TV, 350) },
  { file: VIEW, component: 'RemotePadView', variant: 'default-pad', state: 'no-power', render: () => defaultPad(TV, 350, { hidePower: true }) },
  { file: VIEW, component: 'RemotePadView', variant: 'default-pad', state: 'tile', render: () => defaultPad(TV, 340, { height: 300, hidePower: true }) },
  { file: VIEW, component: 'RemotePadView', variant: 'default-pad', state: 'few-keys', render: () => defaultPad(FEW, 350) },
  { file: NOTICE, component: 'RemoteNotice', variant: 'pad', state: 'loading', render: () => notice('loading') },
  { file: NOTICE, component: 'RemoteNotice', variant: 'pad', state: 'failed', render: () => notice('failed') },
  { file: NOTICE, component: 'RemoteNotice', variant: 'pad', state: 'no-remote', render: () => notice('no-remote') },
  { file: NOTICE, component: 'RemoteNotice', variant: 'pad', state: 'no-layout', render: () => notice('no-layout') },
  // No `unavailable` block: its words are the ones the gallery's own check reads as a block that fell back.
]

const styles = StyleSheet.create({ box: { maxWidth: '100%', alignItems: 'center' }, pad: { width: 340, maxWidth: '100%', padding: SPACING.md, gap: SPACING.md, alignItems: 'center' } })
