/**
 * BottomNavCapsule — the one glass capsule every bottom bar is drawn in: the viewer's
 * `BottomNavBar` and the kit's `AppSections` bar. Same declared height, same side margin, same
 * width cap (`BOTTOM_NAV_MAX_WIDTH`, centred) and same sliding pill, so the two cannot drift.
 * The caller supplies the entries (and an optional trailing cluster) as children.
 */
import React, { useState } from 'react'
import { View, StyleSheet } from 'react-native'

import { GlassGroup, GlassSurface } from '../components/ui/GlassSurface.js'
import { SlidingGlassPill } from '../components/ui/SlidingGlassPill.js'
import { SPACING } from '../theme/tokens.js'
import type { TabPillTarget } from './tab-pill.js'
import {
  BOTTOM_NAV_COMPACT_SIDE_MARGIN,
  BOTTOM_NAV_MAX_WIDTH,
  BOTTOM_NAV_ROW_HEIGHT,
  BOTTOM_NAV_SIDE_MARGIN,
  bottomNavFootprint,
  bottomNavPaddingBottom,
} from './bottom-nav-metrics.js'

export interface BottomNavCapsuleProps {
  readonly testID: string
  readonly pillTestID: string
  readonly insetBottom: number
  /** Lit-entry target for the row width the capsule measured. */
  readonly pillFor: (rowWidth: number) => TabPillTarget
  /** Pin the box to the bottom of its parent (a bar drawn over a screen's content). */
  readonly absolute?: boolean
  /** A fitted bar (the viewer's own, an app's six entries): less side margin and inner padding, the same height (`bottomNavCompact`). */
  readonly compact?: boolean
  /** The width of the entries row, whenever it is measured. */
  readonly onRowWidth?: (rowWidth: number) => void
  /** Drawn after the entries row, inside the capsule (the account cluster). */
  readonly trailing?: React.ReactNode
  /** The entries; each one is `flex: 1` inside the row, or has the width a compact bar fitted for it. */
  readonly children: React.ReactNode
}

export function BottomNavCapsule({ testID, pillTestID, insetBottom, pillFor, absolute = false, compact = false, onRowWidth, trailing, children }: BottomNavCapsuleProps): React.JSX.Element {
  const [rowWidth, setRowWidth] = useState(0)
  return (
    <View
      testID={testID}
      // Transparent box: only the capsule takes touches, the margins and the gap below stay reachable.
      pointerEvents="box-none"
      style={[
        styles.box,
        absolute ? styles.absolute : null,
        compact ? styles.compactBox : null,
        { height: bottomNavFootprint({ visible: true, insetBottom }), paddingBottom: bottomNavPaddingBottom(insetBottom) },
      ]}
    >
      <View style={styles.capped} pointerEvents="box-none">
        <GlassGroup>
          <GlassSurface variant="bar" style={styles.capsule} contentStyle={compact ? [styles.capsuleRow, styles.compactRow] : styles.capsuleRow}>
            <View
              style={styles.itemsRow}
              onLayout={(e) => {
                setRowWidth(e.nativeEvent.layout.width)
                onRowWidth?.(e.nativeEvent.layout.width)
              }}
            >
              {rowWidth > 0 ? <SlidingGlassPill target={pillFor(rowWidth)} testID={pillTestID} /> : null}
              {children}
            </View>
            {trailing}
          </GlassSurface>
        </GlassGroup>
      </View>
    </View>
  )
}

/** Style of one entry inside the capsule row. `display: 'flex'`: on the web an entry is an anchor (inline by default). */
export const bottomNavItemStyle = StyleSheet.create({
  item: { display: 'flex', flex: 1, alignSelf: 'stretch' },
}).item

const styles = StyleSheet.create({
  box: { paddingHorizontal: BOTTOM_NAV_SIDE_MARGIN, justifyContent: 'flex-end', alignItems: 'center' },
  compactBox: { paddingHorizontal: BOTTOM_NAV_COMPACT_SIDE_MARGIN },
  absolute: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  capped: { width: '100%', maxWidth: BOTTOM_NAV_MAX_WIDTH },
  capsule: { height: BOTTOM_NAV_ROW_HEIGHT },
  capsuleRow: { flexDirection: 'row', alignItems: 'center', height: BOTTOM_NAV_ROW_HEIGHT, padding: SPACING.sm },
  compactRow: { padding: SPACING.xs },
  itemsRow: { flex: 1, flexDirection: 'row', alignSelf: 'stretch' },
})
