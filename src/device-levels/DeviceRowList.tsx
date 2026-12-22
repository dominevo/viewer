/**
 * DeviceRowList — a list of devices drawn as Rows: one column, two when the LIST itself is wide enough (measured, not
 * the window, so a narrow sheet on a wide screen stays one). A device whose design is not here yet (pending, failed,
 * none for it, or one this viewer cannot draw) gets `renderFallback` in its place, on its own line: not-yet-known is
 * never drawn as absent.
 */
import React, { useState } from 'react'
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native'

import { SPACING } from '../theme/tokens.js'
import { DeviceRow } from './DeviceRow.js'
import { listColumns } from './row-layout.js'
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
  const columns = listColumns(width)
  const cell = width === null || columns === 1 ? null : (width - ROW_LIST_GAP) / 2
  return (
    <View style={styles.list} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} testID="device-row-list">
      {items.map((item) => {
        const row = data.rowOf(item.deviceId)
        if (row === null) return <View key={item.deviceId} style={styles.full}>{renderFallback(item)}</View>
        return (
          <View key={item.deviceId} style={cell === null ? styles.full : { width: cell }}>
            <DeviceRow
              deviceId={item.deviceId}
              name={item.name}
              online={item.online}
              row={row}
              customIcon={item.customIcon ?? null}
              badges={item.badges}
              openLabel={item.openLabel}
              onOpen={item.onOpen}
            />
          </View>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  list: { flexDirection: 'row', flexWrap: 'wrap', gap: ROW_LIST_GAP },
  full: { width: '100%' },
})
