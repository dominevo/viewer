/**
 * use-bottom-nav-fit — measures a bottom bar's labels and its row, and answers how the entries share
 * it (`bottom-nav-fit.ts`). One measurement for every compact bar: the viewer's `BottomNavBar` and
 * the bar an app with six sections draws (`AppSections`).
 */
import React, { useCallback, useState } from 'react'
import { StyleSheet, Text, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native'

import { fitBottomNav, slotPillTarget, type BottomNavFit } from './bottom-nav-fit.js'
import { BOTTOM_NAV_LABEL_SIZE, BOTTOM_NAV_MIN_LABEL_SIZE } from './bottom-nav-metrics.js'
import { bottomNavItemStyle } from './BottomNavCapsule.js'
import type { TabPillTarget } from './tab-pill.js'

export interface MeasuredBottomNav {
  /** `null` until everything is measured. */
  readonly fit: BottomNavFit | null
  /** Drawn at the smallest size until the labels are measured, a frame later: never cut, never overlapping. */
  readonly labelSize: number
  readonly onRowWidth: (width: number) => void
  readonly onLabelWidth: (label: string, width: number) => void
}

export function useBottomNavFit(labels: readonly string[]): MeasuredBottomNav {
  const { fontScale } = useWindowDimensions()
  const [rowWidth, setRowWidth] = useState(0)
  const [measured, setMeasured] = useState<Readonly<Record<string, number>>>({})
  const onLabelWidth = useCallback(
    (label: string, width: number): void => setMeasured((prev) => (prev[label] === width ? prev : { ...prev, [label]: width })),
    [],
  )
  const fit = fitBottomNav({ rowWidth, labelWidths: labels.map((label) => measured[label]), fontScale })
  return { fit, labelSize: fit?.labelSize ?? BOTTOM_NAV_MIN_LABEL_SIZE, onRowWidth: setRowWidth, onLabelWidth }
}

/** The style of entry `index`: its fitted width, or an equal share while nothing is measured. */
export function fittedItemStyle(fit: BottomNavFit | null, index: number): StyleProp<ViewStyle> {
  return fit === null ? bottomNavItemStyle : [bottomNavItemStyle, { flex: fit.slots[index] }]
}

/** The lit pill over fitted slots, or `equal` while nothing is measured. */
export function fittedPillTarget(fit: BottomNavFit | null, index: number, equal: TabPillTarget): TabPillTarget {
  return fit === null ? equal : slotPillTarget(index, fit.slots)
}

export interface BottomNavLabelProbeProps {
  readonly labels: readonly string[]
  readonly onWidth: (label: string, width: number) => void
  readonly testID: string
}

/** The labels at the bar's usual size, drawn nowhere and read by nobody: only their widths are wanted. */
export function BottomNavLabelProbe({ labels, onWidth, testID }: BottomNavLabelProbeProps): React.JSX.Element {
  return (
    <View style={styles.probe} pointerEvents="none" aria-hidden importantForAccessibility="no-hide-descendants" testID={testID}>
      <View style={styles.probeRow}>
        {[...new Set(labels)].map((label) => (
          <Text key={label} style={styles.probeLabel} numberOfLines={1} allowFontScaling={false} onLayout={(e) => onWidth(label, e.nativeEvent.layout.width)}>
            {label}
          </Text>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  // Wide enough that no label is squeezed by its neighbours while it is measured.
  probe: { position: 'absolute', width: 0, height: 0, overflow: 'hidden', opacity: 0 },
  probeRow: { flexDirection: 'row', width: 4000 },
  probeLabel: { fontSize: BOTTOM_NAV_LABEL_SIZE, flexShrink: 0 },
})
