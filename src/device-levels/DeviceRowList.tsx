/**
 * DeviceRowList — a list of devices drawn as Rows: one column, two when the LIST itself is wide enough (measured, not
 * the window, so a narrow sheet on a wide screen stays one). One column draws the compact Row (one line, 52 pt),
 * two draw the two-level Row (76 pt). A device still waiting for the hub draws a placeholder
 * of the Row's own height (never the present row first, then the Row); one the hub has no drawable design for gets
 * `renderFallback`. Both take one cell like a Row. One armed confirm serves the whole list.
 */
import React, { useState } from 'react'
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native'

import { SkeletonBox } from '../components/ui/SkeletonBox.js'
import { useArmedConfirm } from '../hero/row-arm.js'
import { RADIUS, SPACING } from '../theme/tokens.js'
import { DeviceRow } from './DeviceRow.js'
import { ListArmContext } from './row-arm-scope.js'
import { listColumns, ROW_HEIGHT, ROW_HEIGHT_COMPACT, rowDensity } from './row-layout.js'
import type { LevelData } from './use-level-data.js'

export const ROW_LIST_GAP = SPACING.md

export interface LevelListItem {
  readonly deviceId: number
  readonly name: string
  readonly online: boolean
  readonly customIcon?: string | null
  readonly badges?: readonly string[]
  readonly openLabel: string
  readonly onOpen: () => void
}

export interface DeviceRowListProps {
  readonly items: readonly LevelListItem[]
  /** The hub's answers for these devices (`useLevelData`); the caller holds them to know which rows fall back. */
  readonly data: LevelData
  /** The present row of a device the hub has no drawable design for (yet). */
  readonly renderFallback: (item: LevelListItem) => React.ReactNode
}

export function DeviceRowList({ items, data, renderFallback }: DeviceRowListProps): React.JSX.Element {
  const [width, setWidth] = useState<number | null>(null)
  const arm = useArmedConfirm()
  const density = rowDensity(width)
  const cell = width === null || listColumns(width) === 1 ? styles.full : { width: (width - ROW_LIST_GAP) / 2 }
  // Unmeasured, the list has not decided between the compact and the two-level Row: it draws neither, for the one
  // frame its width takes, rather than one and then the other.
  const drawn = density === null ? [] : items
  return (
    <ListArmContext.Provider value={arm}>
      <View style={styles.list} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} testID="device-row-list">
        {drawn.map((item) => {
          const state = data.stateOf(item.deviceId)
          const row = state === 'ready' ? data.rowOf(item.deviceId) : null
          return (
            <View key={item.deviceId} style={cell}>
              {state === 'pending' ? (
                <View style={density === 'compact' ? styles.placeholderCompact : styles.placeholder} testID={`device-row-pending-${item.deviceId}`}>
                  <SkeletonBox style={styles.skeleton} />
                </View>
              ) : row === null ? (
                renderFallback(item)
              ) : (
                <DeviceRow
                  deviceId={item.deviceId}
                  name={item.name}
                  online={item.online}
                  row={row}
                  customIcon={item.customIcon ?? null}
                  badges={item.badges}
                  compact={density === 'compact'}
                  openLabel={item.openLabel}
                  onOpen={item.onOpen}
                />
              )}
            </View>
          )
        })}
      </View>
    </ListArmContext.Provider>
  )
}

const styles = StyleSheet.create({
  list: { flexDirection: 'row', flexWrap: 'wrap', gap: ROW_LIST_GAP },
  full: { width: '100%' },
  placeholder: { height: ROW_HEIGHT, borderRadius: RADIUS.xl, overflow: 'hidden' },
  placeholderCompact: { height: ROW_HEIGHT_COMPACT, borderRadius: RADIUS.xl, overflow: 'hidden' },
  skeleton: { flex: 1 },
})
