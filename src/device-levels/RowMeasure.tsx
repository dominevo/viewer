/**
 * The natural widths a Row decides from: the name, each state part and each action's content, laid out unconstrained
 * in a hidden strip (never seen, never read out, never pressable). The strip reports through `onLayout`; the Row
 * compares them with the width it actually has.
 */
import React from 'react'
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native'

import { ICON, TYPOGRAPHY } from '../theme/tokens.js'
import { ACTION_GAP, ACTION_PAD } from './RowActions.js'
import type { ActionView } from './row-types.js'

/** Wide enough that nothing wraps or clips while being measured. */
const MEASURE_WIDTH = 2000
export const SEPARATOR = ' · '
/** The separator with spaces a line start cannot collapse: a part measured alone is as wide as it is mid-line. */
const SEPARATOR_AS_DRAWN = SEPARATOR.replaceAll(' ', ' ')

export interface RowMeasureProps {
  readonly deviceId: number
  readonly name: string
  readonly parts: readonly string[]
  /**
   * Measure the parts as drawn: the ones named here in the heavier weight (a value, a notice), and each separator
   * at its mid-line width. The compact Row passes it (no slack beside its state); without it the measure is the
   * two-level Row's, unchanged.
   */
  readonly strong?: readonly boolean[]
  readonly actions: readonly ActionView[]
  readonly onMeasure: (key: string) => (event: LayoutChangeEvent) => void
}

export function RowMeasure({ deviceId, name, parts, strong, actions, onMeasure }: RowMeasureProps): React.JSX.Element {
  return (
    <View style={styles.strip} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={styles.item} onLayout={onMeasure('name')} testID={`device-row-measure-name-${deviceId}`}>
        <Text numberOfLines={1} style={styles.name}>
          {name}
        </Text>
      </View>
      {parts.map((text, index) => (
        <View key={`${index}-${text}`} style={styles.item} onLayout={onMeasure(`part-${index}`)} testID={`device-row-measure-part-${deviceId}-${index}`}>
          <Text numberOfLines={1} style={strong?.[index] === true ? styles.stateStrong : styles.state}>
            {index > 0 ? (strong === undefined ? SEPARATOR : SEPARATOR_AS_DRAWN) : ''}
            {text}
          </Text>
        </View>
      ))}
      {actions.map((action) => (
        <View key={action.id} style={[styles.item, styles.action]} onLayout={onMeasure(`action-${action.id}`)} testID={`device-row-measure-action-${deviceId}-${action.id}`}>
          <View style={styles.glyph} />
          <Text numberOfLines={1} style={styles.label}>
            {action.label}
          </Text>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  strip: { position: 'absolute', top: 0, left: 0, width: MEASURE_WIDTH, opacity: 0 },
  item: { alignSelf: 'flex-start' },
  action: { flexDirection: 'row', alignItems: 'center', gap: ACTION_GAP, paddingHorizontal: ACTION_PAD },
  glyph: { width: ICON.md, height: ICON.md },
  name: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
  state: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.regular },
  stateStrong: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
  label: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
})
