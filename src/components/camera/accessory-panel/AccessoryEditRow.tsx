/**
 * AccessoryEditRow — a row of the camera's Devices panel while the list is edited (planning#1542): the compact device
 * Row (tile, colour, name, state under it) with the list's own commands at the right: up, down, hide or show, and a
 * bin for a device added on this phone. A server-linked device has no bin: the viewer does not write the hub's links.
 *
 * It draws the hub's answers and holds no runner, so no device command can be sent from it. A device the hub has no
 * drawable design for (or whose design could not be read) keeps the state view mode shows for it, from the same hero row
 * model (`fallback-view.ts`). A state that is not known is said so, never drawn as off: nothing while the hub has not
 * answered, "State unknown" when that second read failed too, or answered that the hub does not know.
 *
 * What can be tapped here and not in view mode wears a dashed mark: the icon (choose another) and the name. The name
 * is a field in the row, not a dialog: two hosts of the panel are native modals, and on iOS a second one over them is
 * never presented, which left the interface stuck.
 */
import React, { memo, useCallback, useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { HeroRowModel } from '@dominevo/types'

import type { AccessoryPanelRow } from '../../../accessories/accessory-panel-rows.js'
import { useLevelClient } from '../../../device-levels/level-client.js'
import {
  COMPACT_GLYPH,
  COMPACT_PADDING_V,
  COMPACT_STATE_LINE,
  COMPACT_TILE_RADIUS,
  compactRow,
  restingParts,
  RowStateText,
  useRowWidths,
  type ShownPart,
} from '../../../device-levels/compact-row.js'
import { IconGroup } from '../../../device-levels/IconGroup.js'
import { ACTION_GAP } from '../../../device-levels/RowActions.js'
import { fitParts } from '../../../device-levels/row-layout.js'
import { RowMeasure } from '../../../device-levels/RowMeasure.js'
import { tilePaint } from '../../../device-levels/row-paint.js'
import { resolveRow } from '../../../device-levels/row-resolve.js'
import type { LevelData } from '../../../device-levels/use-level-data.js'
import { heroLocale } from '../../../hero/hero-view.js'
import { hapticTap } from '../../../lib/haptics.js'
import { ArrowDown, ArrowUp, Eye, EyeOff, Trash2 } from '../../../lib/icons.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { accentInk, TYPOGRAPHY } from '../../../theme/tokens.js'
import { CatalogIcon } from '../../CatalogIcon.js'
import { isDeviceOffline } from '../../device/device-reachability.js'
import { fallbackView } from './fallback-view.js'

export interface AccessoryEditRowProps {
  readonly row: AccessoryPanelRow
  /** The hub's answers for the list (`useLevelData`), the same ones view mode draws. */
  readonly data: LevelData
  /** The hub's hero row model for a device without a drawable design, the one view mode falls back to; `null` = none. */
  readonly model: HeroRowModel | null
  /** That model is still being read, so its absence says nothing yet. */
  readonly modelPending: boolean
  readonly first: boolean
  readonly last: boolean
  /** An icon the operator picked on this phone, if any. */
  readonly customIcon: string | null
  /** Commit a new LOCAL name; an empty string goes back to the hub's name. */
  readonly onRename: (row: AccessoryPanelRow, name: string) => void
  readonly onPickIcon: (row: AccessoryPanelRow) => void
  readonly onMove: (row: AccessoryPanelRow, delta: -1 | 1) => void
  readonly onToggleHidden: (row: AccessoryPanelRow) => void
  readonly onRemove: (row: AccessoryPanelRow) => void
}

/** Keeps the state line's height while there is nothing to say on it. */
const EMPTY_LINE: ShownPart = { text: ' ', priority: 0, kind: 'text' }
const NO_ACTIONS = [] as const

export const AccessoryEditRow = memo(function AccessoryEditRow({
  row,
  data,
  model,
  modelPending,
  first,
  last,
  customIcon,
  onRename,
  onPickIcon,
  onMove,
  onToggleHidden,
  onRemove,
}: AccessoryEditRowProps): React.JSX.Element {
  const { t, i18n } = useTranslation()
  const { colors, mode } = useTheme()
  const connected = useLevelClient().connected
  const { widths, column, measure, measureColumn } = useRowWidths()
  const { id } = row.device
  const answer = data.stateOf(id)
  const held = data.rowOf(id)
  const resolved = held === null ? null : resolveRow(held.spec, held.data, row.label, null)
  const fallback =
    resolved !== null || model === null
      ? null
      : fallbackView(model, heroLocale(i18n.language), {
          on: t('v2.accessories.on'),
          off: t('v2.accessories.off'),
          offline: t('v2.common.offline'),
          unknown: t('v2.accessories.stateUnknown'),
        })
  // A device the hub has an answer for says it, its own "unknown" or "jammed" included. What is merely held from
  // before a lost connection is no claim about now: it only names the icon.
  const view = answer === 'ready' || connected ? (resolved ?? fallback) : null
  const waiting = answer === 'pending' || (connected && modelPending)
  const offline = isDeviceOffline(row.device.online)
  const vars = { device: row.label }

  const badges = [
    row.origin === 'local' ? t('v2.accessoryPanel.localBadge') : null,
    row.hidden ? t('v2.accessoryPanel.hiddenBadge') : null,
  ].filter((badge): badge is string => badge !== null)
  const unknown = view === null && !waiting && !offline ? [{ text: t('v2.accessories.stateUnknown'), priority: 0, kind: 'text' as const }] : []
  const said = [...unknown, ...restingParts({ view, offline: offline ? t('v2.common.offline') : null, badges })]
  const parts = said.length === 0 ? [EMPTY_LINE] : said
  const shown =
    column === null ? parts.map(() => true) : fitParts(parts.map((p, i) => ({ width: widths[`part-${i}`] ?? 0, priority: p.priority })), column)

  const paint = tilePaint({ tone: view?.tone ?? 'muted', lit: view?.lit ?? false, offline: offline || row.hidden }, colors)
  const nameColor = row.hidden ? colors.foregroundSubtle : offline ? colors.foregroundMuted : colors.foreground
  const mark = accentInk(mode)

  return (
    <View style={[compactRow.card, { borderColor: colors.border, backgroundColor: colors.background }]} testID={`device-edit-row-${id}`}>
      <Pressable
        onPress={() => {
          hapticTap()
          onPickIcon(row)
        }}
        accessibilityRole="button"
        accessibilityLabel={t('v2.accessoryPanel.icon', vars)}
        testID={`device-edit-tile-${id}`}
        style={[compactRow.tile, { backgroundColor: paint.background }]}
      >
        <CatalogIcon iconKey={customIcon ?? resolved?.iconKey ?? fallback?.iconKey ?? row.iconKey} size={COMPACT_GLYPH} color={paint.foreground} />
        <View pointerEvents="none" style={[styles.tileMark, { borderColor: mark }]} testID={`device-edit-tile-mark-${id}`} />
      </Pressable>
      <View style={compactRow.text} onLayout={measureColumn}>
        <NameField row={row} color={nameColor} mark={mark} onRename={onRename}>
          <RowStateText parts={parts} shown={shown} style={compactRow.state} testID={`device-edit-state-${id}`} />
        </NameField>
      </View>
      <View style={styles.commands}>
        <IconGroup
          buttons={[
            { key: 'up', icon: ArrowUp, label: t('v2.accessoryPanel.moveUp', vars), disabled: first, onPress: () => onMove(row, -1) },
            { key: 'down', icon: ArrowDown, label: t('v2.accessoryPanel.moveDown', vars), disabled: last, onPress: () => onMove(row, 1) },
          ]}
        />
        <IconGroup
          buttons={[
            {
              key: 'visibility',
              icon: row.hidden ? Eye : EyeOff,
              label: row.hidden ? t('v2.accessoryPanel.show', vars) : t('v2.accessoryPanel.hide', vars),
              onPress: () => onToggleHidden(row),
            },
            ...(row.origin === 'local'
              ? [{ key: 'remove', icon: Trash2, label: t('v2.accessoryPanel.remove', vars), tint: colors.danger, onPress: () => onRemove(row) }]
              : []),
          ]}
        />
      </View>
      <RowMeasure
        deviceId={id}
        name={row.label}
        parts={parts.map((p) => p.text)}
        strong={parts.map((p) => p.kind === 'value')}
        actions={NO_ACTIONS}
        onMeasure={measure}
      />
    </View>
  )
})

interface NameFieldProps {
  readonly row: AccessoryPanelRow
  readonly color: string
  readonly mark: string
  readonly onRename: (row: AccessoryPanelRow, name: string) => void
  /** The state line, under the name. */
  readonly children: React.ReactNode
}

/**
 * The name as a field. An unseen copy of the text gives the dashed line the width of the name, while the field itself
 * lies over the whole text column, so a short name is not a small target.
 */
function NameField({ row, color, mark, onRename, children }: NameFieldProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { fontScale } = useWindowDimensions()
  // Typed text is local, so a keystroke does not write the store. It follows the row's label whenever that changes
  // from outside (a sync, or the hub's name after the field is emptied), during render: an effect would show the old
  // text for a frame.
  const [draft, setDraft] = useState(row.label)
  const [seededFrom, setSeededFrom] = useState(row.label)
  if (seededFrom !== row.label) {
    setSeededFrom(row.label)
    setDraft(row.label)
  }
  const commit = useCallback((): void => {
    if (draft !== row.label) onRename(row, draft)
  }, [draft, row, onRename])

  return (
    <>
      <View style={styles.name} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
        <Text numberOfLines={1} style={[compactRow.name, styles.ghost]}>
          {draft === '' ? row.device.name : draft}
        </Text>
        <View style={styles.underline}>
          <View style={[styles.dashes, { borderColor: mark }]} testID={`device-edit-name-mark-${row.device.id}`} />
        </View>
      </View>
      {children}
      <TextInput
        value={draft}
        onChangeText={setDraft}
        onBlur={commit}
        onSubmitEditing={commit}
        returnKeyType="done"
        // The hub's own name, so an empty field shows what it falls back to.
        placeholder={row.device.name}
        placeholderTextColor={colors.foregroundSubtle}
        selectTextOnFocus
        accessibilityLabel={t('v2.accessoryPanel.rename', { device: row.label })}
        testID={`device-edit-name-${row.device.id}`}
        style={[styles.input, { color, paddingBottom: COMPACT_PADDING_V + COMPACT_STATE_LINE * fontScale }]}
      />
    </>
  )
}

const MARK = 1
/** The dashed line stands off the tile, so it reads on a lit one too. */
const TILE_MARK_REACH = 3

const styles = StyleSheet.create({
  commands: { flexDirection: 'row', alignItems: 'center', gap: ACTION_GAP, flexShrink: 0 },
  tileMark: {
    position: 'absolute',
    top: -TILE_MARK_REACH,
    bottom: -TILE_MARK_REACH,
    left: -TILE_MARK_REACH,
    right: -TILE_MARK_REACH,
    borderWidth: MARK,
    borderStyle: 'dashed',
    borderRadius: COMPACT_TILE_RADIUS + TILE_MARK_REACH,
  },
  name: { alignSelf: 'flex-start', maxWidth: '100%' },
  ghost: { opacity: 0 },
  // iOS draws no dashed border on one side alone: a dashed box is clipped to its top edge.
  underline: { position: 'absolute', left: 0, right: 0, bottom: 0, height: MARK, overflow: 'hidden' },
  dashes: { height: 4 * MARK, borderWidth: MARK, borderStyle: 'dashed' },
  input: {
    position: 'absolute',
    top: -COMPACT_PADDING_V,
    bottom: -COMPACT_PADDING_V,
    left: 0,
    right: 0,
    paddingTop: COMPACT_PADDING_V,
    paddingHorizontal: 0,
    fontSize: TYPOGRAPHY.size.md,
    fontWeight: TYPOGRAPHY.weight.medium,
  },
})
