/**
 * ReorderList — rows a person puts in order (an order of precedence, of languages). The handle is dragged (the app's own
 * control drag, which holds the page and the sheet still meanwhile); a screen reader has "Move up" and "Move down" on it,
 * a keyboard the two arrows. The order is the caller's: the list says the new one once, and draws what it is given.
 * Rows are one line and of one height. One row has no handle; no row draws nothing. Put it in a `Section`.
 */
import React, { useState } from 'react'
import { Platform, Pressable, StyleSheet, Text, View, type AccessibilityActionEvent, type ViewProps, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'

import { ChevronRight, Equal } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { CONTROL, ICON, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { dropIndex, moved, shiftOf } from './reorder-list-model.js'
import { useControlDrag } from './use-control-drag.js'

export interface ReorderRow {
  readonly id: string
  readonly label: string
  /** Muted, at the end of the row. */
  readonly value?: string
  /** The row opens something: it is pressable and wears a chevron. */
  readonly onPress?: () => void
}

export interface ReorderListProps {
  readonly rows: readonly ReorderRow[]
  /** Every id, in the new order. Only when the order changed. */
  readonly onReorder: (ids: string[]) => void
  readonly testID?: string
}

/** The row in the air: which one, and how far the finger went. Where it is and where it would fall are read at render. */
interface Held {
  readonly id: string
  readonly dy: number
  readonly height: number
}

/** The held row in the list as it is now. */
interface Carried {
  readonly from: number
  readonly to: number
  readonly dy: number
  readonly height: number
}

/** `null` when the held row is not there any more, or is the only one: then nothing is shifted or lifted. */
function carriedIn(rows: readonly ReorderRow[], held: Held | null): Carried | null {
  if (held === null || rows.length <= 1) return null
  const from = rows.findIndex((row) => row.id === held.id)
  if (from < 0) return null
  const { height } = held
  const dy = Math.max(-from * height, Math.min((rows.length - 1 - from) * height, held.dy))
  return { from, to: dropIndex(from, dy, height, rows.length), dy, height }
}

/** Points a finger moves before it is a drag or a scroll. */
const SLOP = 4

/** A browser keeps the page still by this, and says what the pointer can do. */
type WebHandle = ViewStyle & { readonly touchAction?: 'none'; readonly userSelect?: 'none' }
const WEB_HANDLE: WebHandle = { touchAction: 'none', userSelect: 'none', cursor: 'pointer' }

type KeyDownEvent = Parameters<NonNullable<ViewProps['onKeyDown']>>[0]

export function ReorderList({ rows, onReorder, testID }: ReorderListProps): React.JSX.Element | null {
  const [held, setHeld] = useState<Held | null>(null)
  const carried = carriedIn(rows, held)
  // A gesture whose row left ends without a word on a phone: forgotten here, or it is lifted again if the row returns.
  if (held !== null && carried === null) setHeld(null)
  if (rows.length === 0) return null
  const reorder = (from: number, to: number): void => {
    if (to === from || to < 0 || to >= rows.length) return
    onReorder(moved(rows, from, to).map((row) => row.id))
  }
  return (
    <View testID={testID}>
      {rows.map((row, index) => (
        <Line
          key={row.id}
          row={row}
          index={index}
          count={rows.length}
          carried={carried}
          onHeld={setHeld}
          onMove={reorder}
          {...(testID !== undefined ? { testID: `${testID}-${row.id}` } : {})}
        />
      ))}
    </View>
  )
}

interface LineProps {
  readonly row: ReorderRow
  readonly index: number
  readonly count: number
  readonly carried: Carried | null
  readonly onHeld: (held: Held | null) => void
  readonly onMove: (from: number, to: number) => void
  readonly testID?: string
}

function Line({ row, index, count, carried, onHeld, onMove, testID }: LineProps): React.JSX.Element {
  const { colors } = useTheme()
  const [height, setHeight] = useState(0)
  const lifted = carried !== null && carried.from === index
  const offset = carried === null ? 0 : lifted ? carried.dy : shiftOf(index, carried.from, carried.to, carried.height)
  const last = index === count - 1
  const name = row.value === undefined ? row.label : `${row.label}, ${row.value}`
  const words = (
    <>
      <Text numberOfLines={1} style={[styles.label, { color: colors.foreground }]}>{row.label}</Text>
      {row.value !== undefined ? <Text numberOfLines={1} style={[styles.value, { color: colors.foregroundMuted }]}>{row.value}</Text> : null}
    </>
  )
  return (
    <View
      testID={testID}
      onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
      style={[
        styles.row,
        { borderBottomColor: colors.borderSubtle, borderBottomWidth: last ? 0 : 1, transform: [{ translateY: offset }] },
        lifted ? [styles.lifted, { backgroundColor: colors.surfaceHover }] : null,
      ]}
    >
      {row.onPress !== undefined ? (
        <Pressable accessibilityRole="button" accessibilityLabel={name} onPress={row.onPress} style={styles.words}>
          {words}
        </Pressable>
      ) : (
        <View style={styles.words}>{words}</View>
      )}
      {count > 1 ? <Handle id={row.id} label={row.label} index={index} count={count} height={height} onHeld={onHeld} onMove={onMove} /> : null}
      {row.onPress !== undefined ? (
        // A second place to press for a finger and a pointer; the words above are the control a reader and Tab get.
        <Pressable accessible={false} tabIndex={-1} aria-hidden importantForAccessibility="no-hide-descendants" accessibilityElementsHidden onPress={row.onPress} style={styles.chevron}>
          <ChevronRight size={ICON.lg} color={colors.foregroundSubtle} />
        </Pressable>
      ) : null}
    </View>
  )
}

interface HandleProps {
  readonly id: string
  readonly label: string
  readonly index: number
  readonly count: number
  readonly height: number
  readonly onHeld: (held: Held | null) => void
  readonly onMove: (from: number, to: number) => void
}

function Handle({ id, label, index, count, height, onHeld, onMove }: HandleProps): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const drag = useControlDrag<number, number>({
    enabled: true,
    begin: () => (height > 0 ? index : null),
    meaning: (dx, dy) => (Math.max(Math.abs(dx), Math.abs(dy)) <= SLOP ? null : Math.abs(dy) >= Math.abs(dx) ? 'slide' : 'scroll'),
    under: (_from, _dx, dy) => Math.max(-index * height, Math.min((count - 1 - index) * height, dy)),
    same: (a, b) => a === b,
    onPreview: (dy) => onHeld(dy === null ? null : { id, dy, height }),
    onCommit: (dy) => onMove(index, dropIndex(index, dy, height, count)),
    holdsPage: true,
  })
  const actions = [
    ...(index > 0 ? [{ name: 'moveUp', label: t('v2.kitSettings.moveUp') }] : []),
    ...(index < count - 1 ? [{ name: 'moveDown', label: t('v2.kitSettings.moveDown') }] : []),
  ]
  const onKeyDown = (event: KeyDownEvent): void => {
    const { key } = event.nativeEvent
    if (key !== 'ArrowUp' && key !== 'ArrowDown') return
    event.preventDefault()
    onMove(index, index + (key === 'ArrowUp' ? -1 : 1))
  }
  return (
    <View
      {...drag.handlers}
      accessible
      accessibilityRole="button"
      accessibilityLabel={t('v2.kit.reorder.handle', { label })}
      accessibilityActions={actions}
      onAccessibilityAction={({ nativeEvent }: AccessibilityActionEvent) => onMove(index, index + (nativeEvent.actionName === 'moveUp' ? -1 : 1))}
      tabIndex={0}
      onKeyDown={onKeyDown}
      style={[styles.handle, Platform.OS === 'web' ? WEB_HANDLE : null]}
    >
      {/* The icon takes no touch: a finger is measured in the box. */}
      <View pointerEvents="none">
        <Equal size={ICON.lg} color={colors.foregroundMuted} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: SPACING.xl, paddingRight: SPACING.md, minHeight: CONTROL.lg },
  lifted: { zIndex: 1 },
  words: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: SPACING.lg, alignSelf: 'stretch' },
  label: { flex: 1, fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.medium },
  value: { fontSize: TYPOGRAPHY.size.md, maxWidth: '55%' },
  handle: { width: CONTROL.md, height: CONTROL.lg, alignItems: 'center', justifyContent: 'center' },
  chevron: { height: CONTROL.lg, justifyContent: 'center', paddingHorizontal: SPACING.xs },
})
