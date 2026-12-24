/**
 * The compact Row's look, for every row drawn like one: the device Row of a one-column list (`DeviceRow`), the same row
 * while its list is edited, and the camera's power row. One card of 52 pt, a 36 pt icon tile, the name and the state
 * under it.
 */
import React, { useCallback, useState } from 'react'
import { StyleSheet, Text, type LayoutChangeEvent, type TextStyle } from 'react-native'

import { useTheme } from '../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { SEPARATOR } from './RowMeasure.js'
import { ROW_HEIGHT_COMPACT } from './row-layout.js'
import type { RowView, StatePart } from './row-types.js'

export const ROW_BORDER = 1
export const ROW_GAP = 10
export const ROW_RADIUS = 14
export const COMPACT_TILE = 36
export const COMPACT_TILE_RADIUS = 10
export const COMPACT_GLYPH = 20
export const COMPACT_PADDING_V = 7
export const COMPACT_STATE_LINE = 16
const COMPACT_NAME_LINE = 19

export interface ShownPart extends StatePart {
  readonly tone?: 'warning' | 'danger'
}

export interface RestingParts {
  /** What the hub says of the device; `null` when there is nothing to say yet. */
  readonly view: Pick<RowView, 'value' | 'state'> | null
  /** The word for offline, when the device is: it replaces the last state. */
  readonly offline: string | null
  readonly badges: readonly string[]
}

/** The state line of a row at rest: the value, the state (or offline), then the list's own badges. */
export function restingParts({ view, offline, badges }: RestingParts): readonly ShownPart[] {
  const said = view === null ? [] : [...(view.value === null ? [] : [{ text: view.value, priority: 0, kind: 'value' as const }]), ...view.state]
  return [
    ...(offline === null ? said : [{ text: offline, priority: 0, kind: 'text' as const }]),
    ...badges.map((text) => ({ text, priority: 0, kind: 'text' as const })),
  ]
}

export interface RowWidths {
  readonly widths: Readonly<Record<string, number>>
  /** The width of the text column; `null` until it is laid out. */
  readonly column: number | null
  readonly measure: (key: string) => (event: LayoutChangeEvent) => void
  readonly measureColumn: (event: LayoutChangeEvent) => void
}

/** What a row measures to decide which parts of its state fit. */
export function useRowWidths(): RowWidths {
  const [widths, setWidths] = useState<Readonly<Record<string, number>>>({})
  const [column, setColumn] = useState<number | null>(null)
  const measure = useCallback(
    (key: string) => (event: LayoutChangeEvent): void => {
      const width = Math.ceil(event.nativeEvent.layout.width)
      setWidths((prev) => (prev[key] === width ? prev : { ...prev, [key]: width }))
    },
    [],
  )
  const measureColumn = useCallback((event: LayoutChangeEvent): void => setColumn(Math.floor(event.nativeEvent.layout.width)), [])
  return { widths, column, measure, measureColumn }
}

export interface RowStateTextProps {
  readonly parts: readonly ShownPart[]
  readonly shown: readonly boolean[]
  readonly style: TextStyle
  readonly testID: string
}

/** One line of state: the parts that fit, separated; a value and a notice in the heavier weight. */
export function RowStateText({ parts, shown, style, testID }: RowStateTextProps): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <Text numberOfLines={1} style={[style, { color: colors.foregroundMuted }]} testID={testID}>
      {parts.map((part, index) =>
        shown[index] === true ? (
          <Text
            key={`${index}-${part.text}`}
            style={
              part.tone !== undefined
                ? { color: part.tone === 'warning' ? colors.warning : colors.danger, fontWeight: TYPOGRAPHY.weight.medium }
                : part.kind === 'value'
                  ? { color: colors.foreground, fontWeight: TYPOGRAPHY.weight.medium }
                  : undefined
            }
          >
            {(index > 0 && parts.slice(0, index).some((_, i) => shown[i] === true) ? SEPARATOR : '') + part.text}
          </Text>
        ) : null,
      )}
    </Text>
  )
}

export const compactRow = StyleSheet.create({
  // The height is a floor: a larger text size grows the row instead of clipping it.
  card: {
    minHeight: ROW_HEIGHT_COMPACT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: ROW_GAP,
    paddingVertical: COMPACT_PADDING_V,
    paddingHorizontal: SPACING.md,
    borderWidth: ROW_BORDER,
    borderRadius: ROW_RADIUS,
    overflow: 'hidden',
  },
  tile: { width: COMPACT_TILE, height: COMPACT_TILE, borderRadius: COMPACT_TILE_RADIUS, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0 },
  name: { fontSize: TYPOGRAPHY.size.md, lineHeight: COMPACT_NAME_LINE, fontWeight: TYPOGRAPHY.weight.medium },
  state: { fontSize: TYPOGRAPHY.size.sm, lineHeight: COMPACT_STATE_LINE, fontWeight: TYPOGRAPHY.weight.regular },
})
