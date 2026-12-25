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
import type { RemoteTarget } from './row-types.js'
import type { LevelData } from './use-level-data.js'

export const ROW_LIST_GAP = SPACING.md

export interface LevelListItem {
  readonly deviceId: number
  readonly name: string
  readonly online: boolean
  readonly customIcon?: string | null
  readonly badges?: readonly string[]
  /** This person wants no command on the row. */
  readonly noControls?: boolean
  readonly openLabel: string
  readonly onOpen: () => void
}

export interface DeviceRowListProps {
  readonly items: readonly LevelListItem[]
  /** The hub's answers for these devices (`useLevelData`); the caller holds them to know which rows fall back. */
  readonly data: LevelData
  /** The present row of a device the hub has no drawable design for (yet). */
  readonly renderFallback: (item: LevelListItem) => React.ReactNode
  /** What the present rows are drawn from is still being read: they wait too, instead of changing once it is here. */
  readonly fallbackPending?: boolean
  /**
   * The host's memory of this list's width. A host that unmounts the list and mounts it again in the same place
   * (Edit, then Done) passes one, so the list comes back drawn instead of empty for the frame its width takes.
   */
  readonly widthMemory?: RowListWidthMemory
  /**
   * Opens a media player's remote over the list (planning#1539). Absent = this person may not open one: no row draws
   * the button.
   */
  readonly onOpenRemote?: (target: RemoteTarget) => void
}

export interface RowListWidthMemory {
  current: number | null
}

export function DeviceRowList({ items, data, renderFallback, fallbackPending = false, widthMemory, onOpenRemote }: DeviceRowListProps): React.JSX.Element {
  const [width, setWidth] = useState<number | null>(() => widthMemory?.current ?? null)
  // A width of 0 is a list that is not laid out (its panel hidden while a detail is open in place), not a narrow
  // one: it is not a measure, and the list keeps the Row it had.
  const onLayout = (event: LayoutChangeEvent): void => {
    const measured = event.nativeEvent.layout.width
    if (measured <= 0) return
    if (widthMemory !== undefined) widthMemory.current = measured
    setWidth(measured)
  }
  const arm = useArmedConfirm()
  const density = rowDensity(width)
  const oneColumn = width === null || listColumns(width) === 1
  const cellWidth = width === null ? 0 : oneColumn ? width : (width - ROW_LIST_GAP) / 2
  const cell = oneColumn ? styles.full : { width: cellWidth }
  // Unmeasured, the list has not decided between the compact and the two-level Row: it draws neither, for the one
  // frame its width takes, rather than one and then the other.
  const drawn = density === null ? [] : items
  return (
    <ListArmContext.Provider value={arm}>
      <View style={styles.list} onLayout={onLayout} testID="device-row-list">
        {drawn.map((item) => {
          const state = data.stateOf(item.deviceId)
          const row = state === 'ready' ? data.rowOf(item.deviceId) : null
          return (
            <View key={item.deviceId} style={cell}>
              {state === 'pending' || (row === null && fallbackPending) ? (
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
                  noControls={item.noControls}
                  compact={density === 'compact'}
                  width={cellWidth}
                  onOpenRemote={onOpenRemote}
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
