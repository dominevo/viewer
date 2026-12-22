/**
 * The grid of the editor (planning#1431): the slots of the family and density, a cell drawn with its device's icon,
 * name (the cell's label, else the device name) and current state from the hub's tiles, an empty slot as a dashed "+".
 * A tap selects a cell; a tap on an empty slot asks for a device.
 */
import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { DeviceTile } from '@dominevo/types/client'

import { CatalogIcon } from '../../components/CatalogIcon.js'
import { Plus } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { ICON, RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { rowsOf, shownName, type GridItem } from './grid-preset-model.js'
import type { GridPresetDraft } from './grid-preset-types.js'

const CELL_HEIGHT = 84
const BORDER = 1
const SELECTED_BORDER = 2

export interface GridPreviewProps {
  readonly draft: GridPresetDraft
  readonly tiles: ReadonlyMap<number, DeviceTile>
  /** The slot of the selected cell, if any. */
  readonly selected: number | null
  readonly onSelect: (slot: number) => void
  readonly onAdd: (slot: number) => void
}

export function GridPreview({ draft, tiles, selected, onSelect, onAdd }: GridPreviewProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <View style={[styles.frame, { backgroundColor: colors.backgroundElevated, borderColor: colors.border }]} testID="grid-preview">
      {rowsOf(draft).map((items, row) => (
        <View key={row} style={styles.row}>
          {items.map((item) =>
            item.kind === 'empty' ? (
              <Pressable
                key={`empty-${item.slot}`}
                onPress={() => onAdd(item.slot)}
                accessibilityRole="button"
                accessibilityLabel={t('v2.gridPresets.editor.addDevice')}
                style={[styles.cell, styles.empty, { borderColor: colors.border }]}
                testID={`grid-slot-${item.slot}`}
              >
                <Plus size={ICON.lg} color={colors.foregroundMuted} />
              </Pressable>
            ) : (
              <FilledCell key={`cell-${item.cell.slot}`} item={item} tiles={tiles} selected={selected === item.cell.slot} onSelect={onSelect} />
            ),
          )}
        </View>
      ))}
    </View>
  )
}

function FilledCell({
  item,
  tiles,
  selected,
  onSelect,
}: {
  readonly item: Extract<GridItem, { readonly kind: 'cell' }>
  readonly tiles: ReadonlyMap<number, DeviceTile>
  readonly selected: boolean
  readonly onSelect: (slot: number) => void
}): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { cell } = item
  const tile = tiles.get(cell.deviceId)
  const name = shownName(cell, tile?.name ?? t('v2.gridPresets.editor.unknownDevice'))
  return (
    <Pressable
      onPress={() => onSelect(cell.slot)}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={[
        styles.cell,
        { flex: cell.span, backgroundColor: colors.surface, borderColor: selected ? colors.primary : colors.borderSubtle, borderWidth: selected ? SELECTED_BORDER : BORDER },
      ]}
      testID={`grid-cell-${cell.slot}`}
    >
      <View style={styles.head}>
        <CatalogIcon iconKey={tile?.icon} size={ICON.lg} color={colors.foreground} />
        <View style={styles.texts}>
          <Text numberOfLines={1} style={[styles.name, { color: colors.foreground }]}>
            {name}
          </Text>
          <Text numberOfLines={1} style={[styles.state, { color: colors.foregroundMuted }]}>
            {tile === undefined ? t('v2.gridPresets.editor.stateUnknown') : tile.stateText.text}
          </Text>
        </View>
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  frame: { borderWidth: BORDER, borderRadius: RADIUS.xl, padding: SPACING.md, gap: SPACING.md },
  row: { flexDirection: 'row', gap: SPACING.md },
  cell: { flex: 1, minHeight: CELL_HEIGHT, borderRadius: RADIUS.lg, padding: SPACING.lg, justifyContent: 'center' },
  empty: { borderWidth: BORDER, borderStyle: 'dashed', alignItems: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  texts: { flex: 1 },
  name: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.bold },
  state: { fontSize: TYPOGRAPHY.size.sm },
})
