// i18n-ok-file: sample fixture text of the design gallery (planning#1208); never shown to an operator
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { SPACING } from '../../theme/tokens.js'
import { TileChip } from '../../components/tiles/TileChip.js'
import { TileGlyph } from '../../components/tiles/TileGlyph.js'
import { TileMedium } from '../../components/tiles/TileMedium.js'
import { TileSmall } from '../../components/tiles/TileSmall.js'
import { TileWide } from '../../components/tiles/TileWide.js'
import type { TileProps } from '../../components/tiles/tile-types.js'
import type { GalleryEntry } from '../gallery-types.js'

const noop = (): void => undefined
const F = 'src/components/tiles/'
const WIDTH_SMALL = 200
const WIDTH_MEDIUM = 200
const WIDTH_WIDE = 480

const PILLS = [{ icon: 'battery-full', text: '82%' }, { icon: 'wifi', text: 'Strong' }, { icon: 'clock', text: 'dropped' }] as const

/** One device in each state a tile has to draw; the rest of the props follow from it. */
const STATES: Readonly<Record<string, TileProps>> = {
  on: { visual: { icon: 'lightbulb', tone: 'warning', fill: 'solid' }, title: 'Living room light', subtitle: 'On', pills: PILLS, action: { label: 'Turn off', onPress: noop } },
  off: { visual: { icon: 'lightbulb-off', tone: 'muted', fill: 'outline' }, title: 'Kitchen light', subtitle: 'Off', pills: PILLS.slice(0, 1), action: { label: 'Turn on', onPress: noop } },
  offline: { visual: { icon: 'wifi-off', tone: 'muted', fill: 'outline' }, title: 'Garden light with a very long name that must truncate', subtitle: 'Offline', pills: [] },
  unknown: { visual: { icon: 'lightbulb', tone: 'muted', fill: 'dashed' }, title: 'Hallway light', subtitle: 'Unknown', pills: [] },
  busy: { visual: { icon: 'fan', tone: 'info', fill: 'solid', spinning: true }, title: 'Fan', subtitle: 'Running', pills: PILLS.slice(0, 2), action: { label: 'Stop', onPress: noop, busy: true } },
  guarded: { visual: { icon: 'lock', tone: 'success', fill: 'solid', badge: 'lock' }, title: 'Front door', subtitle: 'Locked', pills: PILLS.slice(0, 2), action: { label: 'Unlock', onPress: noop, disabled: true } },
}

function Stage({ width, children }: { readonly width?: number; readonly children: React.ReactNode }): React.JSX.Element {
  return <View style={width === undefined ? styles.hug : [styles.fit, { width }]}>{children}</View>
}

const entries = (component: string, file: string, draw: (p: TileProps) => React.ReactNode, width?: number): readonly GalleryEntry[] =>
  Object.entries(STATES).map(([state, props]) => ({
    file: `${F}${file}`,
    component,
    variant: 'default',
    state,
    render: () => <Stage width={width}>{draw(props)}</Stage>,
  }))

export const TILE_ENTRIES: readonly GalleryEntry[] = [
  ...entries('TileGlyph', 'TileGlyph.tsx', (p) => <TileGlyph visual={p.visual} size={36} />),
  ...entries('TileChip', 'TileChip.tsx', (p) => <TileChip visual={p.visual} title={p.title} subtitle={p.subtitle} />, WIDTH_SMALL),
  ...entries('TileSmall', 'TileSmall.tsx', (p) => <TileSmall visual={p.visual} title={p.title} subtitle={p.subtitle} action={p.action} />, WIDTH_SMALL),
  ...entries('TileMedium', 'TileMedium.tsx', (p) => <TileMedium {...p} />, WIDTH_MEDIUM),
  ...entries('TileWide', 'TileWide.tsx', (p) => <TileWide {...p} />, WIDTH_WIDE),
]

const styles = StyleSheet.create({ fit: { maxWidth: '100%' }, hug: { alignSelf: 'flex-start', padding: SPACING.md } })
