/**
 * The grid of the editor (planning#1431): the slots of the family and density, a cell drawn with its device's icon,
 * name (the cell's label, else the device name) and current state from the hub's tiles, an empty slot as a dashed "+".
 * A tap selects a cell; a tap on an empty slot asks for a device.
 */
import React, { useState } from 'react'
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { DeviceTile } from '@dominevo/types/client'

import { CatalogIcon } from '../../components/CatalogIcon.js'
import { SkeletonBox } from '../../components/ui/SkeletonBox.js'
import { ChevronDown, ChevronUp, Minus, Plus, Square } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { tileTone } from '../../hero/device-tone.js'
import { toneColor } from '../../hero/hero-view.js'
import { ICON, RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { drawsTitle, gridShapeOf, rowsOf, shownName, type GridItem } from './grid-preset-model.js'
import { previewControls, stateLine, type PreviewControl } from './grid-preview-model.js'
import type { GridPresetDraft } from './grid-preset-types.js'
import type { GridTiles } from './use-grid-presets.js'

const CELL_HEIGHT = 84
const BORDER = 1
const GAP = SPACING.md
const SELECTED_BORDER = 2
const BUTTON_HEIGHT = 30
const NAME_SKELETON_WIDTH = 72
const STATE_SKELETON_WIDTH = 48

export interface GridPreviewProps {
  readonly draft: GridPresetDraft
  readonly tiles: ReadonlyMap<number, DeviceTile>
  /** Whether the hub has answered for the tiles: a missing tile means "no longer available" only once it has. */
  readonly tilesState: GridTiles['state']
  /** The slot of the selected cell, if any. */
  readonly selected: number | null
  readonly onSelect: (slot: number) => void
  readonly onAdd: (slot: number) => void
}

export function GridPreview({ draft, tiles, tilesState, selected, onSelect, onAdd }: GridPreviewProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { cols } = gridShapeOf(draft.family, draft.density)
  const [inner, setInner] = useState<number | null>(null)
  // Every column is the same width whatever its content, and a wide cell is two columns plus the gap between them.
  const column = inner === null ? null : (inner - GAP * (cols - 1)) / cols
  const widthOf = (span: number): ViewStyle =>
    column === null ? { flex: span, minWidth: 0 } : { width: column * span + GAP * (span - 1), flexGrow: 0, flexShrink: 0 }
  return (
    <View style={[styles.frame, { backgroundColor: colors.background, borderColor: colors.border }]} testID="grid-preview">
      {draft.title.trim() !== '' && drawsTitle(draft) ? (
        <Text numberOfLines={1} style={[styles.title, { color: colors.foreground }]} testID="grid-preview-title">
          {draft.title.trim()}
        </Text>
      ) : null}
      <View style={styles.rows} onLayout={(e: LayoutChangeEvent) => setInner(e.nativeEvent.layout.width)}>
      {rowsOf(draft).map((items, row) => (
        <View key={row} style={styles.row}>
          {items.map((item) =>
            item.kind === 'empty' ? (
              <Pressable
                key={`empty-${item.slot}`}
                onPress={() => onAdd(item.slot)}
                accessibilityRole="button"
                accessibilityLabel={t('v2.gridPresets.editor.addDevice')}
                style={[styles.cell, styles.empty, widthOf(1), { borderColor: colors.border }]}
                testID={`grid-slot-${item.slot}`}
              >
                <Plus size={ICON.lg} color={colors.foregroundMuted} />
              </Pressable>
            ) : (
              <FilledCell key={`cell-${item.cell.slot}`} item={item} tiles={tiles} widthStyle={widthOf(item.cell.span)} tilesState={tilesState} stacked={draft.density === 'compact'} selected={selected === item.cell.slot} onSelect={onSelect} />
            ),
          )}
        </View>
      ))}
      </View>
    </View>
  )
}

function FilledCell({
  item,
  tiles,
  tilesState,
  stacked,
  widthStyle,
  selected,
  onSelect,
}: {
  readonly item: Extract<GridItem, { readonly kind: 'cell' }>
  readonly tiles: ReadonlyMap<number, DeviceTile>
  readonly tilesState: GridTiles['state']
  /** Four columns leave a cell too narrow for the icon beside the name: the icon goes above it. */
  readonly stacked: boolean
  readonly widthStyle: ViewStyle
  readonly selected: boolean
  readonly onSelect: (slot: number) => void
}): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { cell } = item
  const tile = tiles.get(cell.deviceId)
  const waiting = tile === undefined && tilesState === 'pending'
  const gone = tile === undefined && (tilesState === 'answered' || tilesState === 'idle')
  // The cell's own label is the user's and is shown whatever the hub said; the device name needs the tile.
  const name = cell.label ?? tile?.name ?? (gone ? t('v2.gridPresets.editor.unavailableDevice') : '')
  const controls = tile === undefined ? [] : previewControls(tile)
  return (
    <Pressable
      onPress={() => onSelect(cell.slot)}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={[
        styles.cell,
        widthStyle,
        { backgroundColor: colors.surface, borderColor: selected ? colors.primary : colors.border, borderWidth: selected ? SELECTED_BORDER : BORDER },
      ]}
      testID={`grid-cell-${cell.slot}`}
    >
      <View style={stacked ? styles.headStacked : styles.head}>
        <CatalogIcon iconKey={tile?.icon} size={ICON.lg} color={tile === undefined ? colors.foregroundMuted : toneColor(tileTone(tile), colors)} />
        <View style={styles.texts}>
          {waiting && cell.label === undefined ? (
            <SkeletonBox style={styles.nameSkeleton} />
          ) : (
            <Text numberOfLines={1} style={[styles.name, { color: colors.foreground }]}>
              {name}
            </Text>
          )}
          {waiting ? (
            <SkeletonBox style={styles.stateSkeleton} />
          ) : (
            <Text numberOfLines={1} style={[styles.state, { color: colors.foregroundMuted }]}>
              {tile === undefined ? '' : stateLine(tile, cell.span === 2)}
            </Text>
          )}
        </View>
        {cell.span === 2 && tile?.value !== undefined && tile.value !== null ? (
          <Text numberOfLines={1} style={[styles.value, { color: colors.foreground }]} testID={`grid-cell-value-${cell.slot}`}>
            {tile.value.text}
          </Text>
        ) : null}
      </View>
      {controls.length > 0 ? (
        // Drawn, not pressable: a tap anywhere on the cell selects it.
        <View style={styles.controls} pointerEvents="none" testID={`grid-cell-controls-${cell.slot}`}>
          {controls.map((control, index) => (
            <ControlButton key={index} control={control} />
          ))}
        </View>
      ) : null}
    </Pressable>
  )
}

function ControlButton({ control }: { readonly control: PreviewControl }): React.JSX.Element {
  const { colors } = useTheme()
  const glyph = (() => {
    switch (control.kind) {
      case 'minus':
        return <Minus size={ICON.lg} color={colors.foreground} />
      case 'plus':
        return <Plus size={ICON.lg} color={colors.foreground} />
      case 'up':
        return <ChevronUp size={ICON.lg} color={colors.foreground} />
      case 'down':
        return <ChevronDown size={ICON.lg} color={colors.foreground} />
      case 'stop':
        return <Square size={ICON.sm} color={colors.foreground} />
      case 'label':
        return (
          <Text numberOfLines={1} style={[styles.buttonLabel, { color: colors.foreground }]}>
            {control.text}
          </Text>
        )
    }
  })()
  return <View style={[styles.button, { backgroundColor: colors.surfaceHover }]}>{glyph}</View>
}

const styles = StyleSheet.create({
  frame: { borderWidth: BORDER, borderRadius: RADIUS.xl, padding: GAP },
  title: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.bold, paddingHorizontal: SPACING.xs, paddingBottom: SPACING.md },
  rows: { gap: GAP },
  row: { flexDirection: 'row', gap: GAP },
  cell: { minHeight: CELL_HEIGHT, borderRadius: RADIUS.lg, padding: SPACING.lg, justifyContent: 'center' },
  empty: { borderWidth: BORDER, borderStyle: 'dashed', alignItems: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  headStacked: { gap: SPACING.xs },
  nameSkeleton: { height: TYPOGRAPHY.size.md, width: NAME_SKELETON_WIDTH },
  stateSkeleton: { height: TYPOGRAPHY.size.sm, width: STATE_SKELETON_WIDTH, marginTop: SPACING.xs },
  texts: { flex: 1 },
  value: { fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.bold },
  controls: { flexDirection: 'row', gap: SPACING.md, marginTop: SPACING.md },
  button: { flex: 1, height: BUTTON_HEIGHT, borderRadius: RADIUS.md, alignItems: 'center', justifyContent: 'center' },
  buttonLabel: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.bold },
  name: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.bold },
  state: { fontSize: TYPOGRAPHY.size.sm },
})
