/**
 * The row as the list will draw it with what is chosen now, at the top of the device's sheet (planning#1543): the
 * list's own row component over the list's own answers, in the list's own density. It is a picture: nothing on it can
 * be pressed or focused, and no command runs from it.
 */
import React, { useCallback, useState } from 'react'
import { StyleSheet, View, type LayoutChangeEvent, type ViewInstance } from 'react-native'

import { DeviceRow } from '../../../device-levels/DeviceRow.js'
import type { LevelListItem } from '../../../device-levels/DeviceRowList.js'
import { ROW_HEIGHT, ROW_HEIGHT_COMPACT, type RowDensity } from '../../../device-levels/row-layout.js'
import type { LevelData } from '../../../device-levels/use-level-data.js'
import { RADIUS } from '../../../theme/tokens.js'
import { SkeletonBox } from '../../ui/SkeletonBox.js'

export interface AccessoryRowPreviewProps {
  readonly item: LevelListItem
  readonly data: LevelData
  readonly density: RowDensity
  readonly renderFallback: (item: LevelListItem) => React.ReactNode
}

const noop = (): void => undefined

/** On the web `pointerEvents` leaves the buttons to the keyboard; `inert` takes them from it too. */
function makeInert(node: ViewInstance | null): void {
  const element: unknown = node
  if (typeof HTMLElement !== 'undefined' && element instanceof HTMLElement) element.setAttribute('inert', '')
}

export function AccessoryRowPreview({ item, data, density, renderFallback }: AccessoryRowPreviewProps): React.JSX.Element {
  const [width, setWidth] = useState<number | null>(null)
  const onLayout = useCallback((event: LayoutChangeEvent): void => setWidth(event.nativeEvent.layout.width), [])
  const state = data.stateOf(item.deviceId)
  const row = state === 'ready' ? data.rowOf(item.deviceId) : null
  const compact = density === 'compact'
  const placeholder = <SkeletonBox style={{ height: compact ? ROW_HEIGHT_COMPACT : ROW_HEIGHT, borderRadius: RADIUS.xl }} />
  return (
    <View
      ref={makeInert}
      onLayout={onLayout}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      style={styles.preview}
      testID="device-sheet-preview"
    >
      {state === 'pending' || width === null ? (
        placeholder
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
          compact={compact}
          width={width}
          inert
          openLabel={item.openLabel}
          onOpen={noop}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({ preview: { width: '100%' } })
