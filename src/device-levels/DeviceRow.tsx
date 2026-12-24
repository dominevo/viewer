/**
 * DeviceRow — the common "Row" level of a device, drawn from the hub's own design (planning#1417 / #1422): an icon
 * tile as tall as the row, then the name with the state at its right, then the actions in equal widths.
 *
 * A tap on the icon, the name or the state opens the device; the buttons only act. Every row is the same height,
 * with or without actions. The hub states the structure and the words (`design.sizes.row`, the tile, the readings);
 * this file measures and draws. Where the name would get under its minimum width the state goes under it;
 * where the words do not fit, every button of the row keeps its icon only. (`NAME_MIN_WIDTH` in `row-layout.ts`.)
 *
 * `compact` (a list of one column, a phone) draws the same content on one line: a smaller tile, the name with the
 * state always under it, and at the right the stepper and the buttons with their icon only. It keeps what
 * `compactRight` keeps of the hub's controls (the rest is on the device page) and grows with the text size. The
 * buttons the hub marks as never dropped come first; the stepper is kept when they leave it room (it takes two of
 * the three places), so a cover's three commands draw without their position stepper.
 *
 * A row made of the tile's units (`row-units.ts`: a media player, a device whose state is not known) keeps what the
 * tile must always offer and drops the rest a whole unit at a time, in both forms; its stepper leads.
 *
 * An action that needs a confirmation arms on the first tap (the state text says "tap again", in the warning
 * colour) and runs on the second (`row-arm.ts`); one that needs an input, or runs locally, opens the device.
 */
import React, { memo, useCallback, useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native'
import { useTranslation } from 'react-i18next'

import { CatalogIcon } from '../components/CatalogIcon.js'
import { isDeviceOffline } from '../components/device/device-reachability.js'
import { armCaptionKey } from '../hero/tile-action.js'
import { TILE_FAILED_MS } from '../hero/tile-quick-action.js'
import { hapticTap } from '../lib/haptics.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { ACTION_GAP, COMPACT_ACTION, RowActions, STEPPER_MIN_WIDTH, WIDE_STEPPER_MIN_WIDTH } from './RowActions.js'
import { armedActionOf, armKey, useListArm } from './row-arm-scope.js'
import { RowMeasure, SEPARATOR } from './RowMeasure.js'
import {
  COMPACT_STEPPER_SLOTS,
  COMPACT_UNIT_SLOTS,
  compactRight,
  fitParts,
  layoutHead,
  NAME_MIN_WIDTH,
  ROW_HEIGHT,
  ROW_HEIGHT_COMPACT,
  showsLabels,
  unitsRight,
  type CompactRight,
} from './row-layout.js'
import { tilePaint } from './row-paint.js'
import { resolveRow } from './row-resolve.js'
import type { ActionView, RemoteTarget, RowView, StatePart, StepperView } from './row-types.js'
import { standInOf } from './stand-in.js'
import type { LevelRow } from './use-level-data.js'
import { useRowRunner } from './use-row-runner.js'

export const ROW_TILE = 56
const ROW_RADIUS = 14
const ROW_PADDING = 9
const ROW_GAP = 10
const HEAD_GAP = SPACING.md
const GLYPH = 28
const BORDER = 1
const COMPACT_TILE = 36
const COMPACT_TILE_RADIUS = 10
const COMPACT_GLYPH = 20
const COMPACT_PADDING_V = 7
const COMPACT_NAME_LINE = 19
const COMPACT_STATE_LINE = 16
/** What a row is wide before its text and its controls: the border, the padding, the icon tile and the gaps. */
const COMPACT_CHROME = 2 * BORDER + 2 * SPACING.md + COMPACT_TILE + 2 * ROW_GAP
const REGULAR_CHROME = 2 * BORDER + 2 * ROW_PADDING + ROW_TILE + ROW_GAP
/** A stepper with its gap, beyond the slots it is counted for. */
const COMPACT_STEPPER_EXTRA = STEPPER_MIN_WIDTH + ACTION_GAP - COMPACT_STEPPER_SLOTS * COMPACT_ACTION
/** The least a two-level button is wide before a unit is dropped: its icon with room around it. */
const REGULAR_ACTION_MIN = 32

/**
 * What a row made of the tile's units keeps in `width`. Compact: up to {@link COMPACT_UNIT_SLOTS}, and an optional unit
 * only while the name keeps {@link NAME_MIN_WIDTH}. Regular: what fits the line under the name.
 */
function fitUnits(view: RowView, compact: boolean, width: number): CompactRight {
  if (!compact) {
    const line = width - REGULAR_CHROME + ACTION_GAP
    return unitsRight(view, line, { action: REGULAR_ACTION_MIN + ACTION_GAP, stepper: WIDE_STEPPER_MIN_WIDTH + ACTION_GAP })
  }
  const room = width - COMPACT_CHROME - NAME_MIN_WIDTH - (view.stepper === null ? 0 : COMPACT_STEPPER_EXTRA)
  const slots = Math.min(COMPACT_UNIT_SLOTS, Math.floor(room / COMPACT_ACTION))
  return unitsRight(view, slots, { action: 1, stepper: COMPACT_STEPPER_SLOTS })
}

export interface DeviceRowProps {
  readonly deviceId: number
  /** What the row is called: the operator's local name, else the hub's. */
  readonly name: string
  readonly online: boolean
  readonly row: LevelRow
  /** An icon the operator picked on this phone; replaces the state icon. */
  readonly customIcon?: string | null
  /** Local / hidden badges: they keep a place in the state text. */
  readonly badges?: readonly string[]
  /** One line (a list of one column) rather than two levels. */
  readonly compact?: boolean
  /** What the row is wide, as its list measured it. */
  readonly width: number
  /** Opens a media player's remote in place; absent = no remote button. */
  readonly onOpenRemote?: (target: RemoteTarget) => void
  readonly openLabel: string
  readonly onOpen: () => void
}

interface ShownPart extends StatePart {
  readonly tone?: 'warning' | 'danger'
}

/** A failure stays on the row for a few seconds, then the state is read as it is. */
function useFor(value: string | null, ms: number): string | null {
  const [shown, setShown] = useState<string | null>(value)
  const [seen, setSeen] = useState<string | null>(value)
  if (seen !== value) {
    setSeen(value)
    setShown(value)
  }
  useEffect(() => {
    if (shown === null) return undefined
    const timer = setTimeout(() => setShown(null), ms)
    return () => clearTimeout(timer)
  }, [shown, ms])
  return shown
}

export const DeviceRow = memo(function DeviceRow({
  deviceId,
  name,
  online,
  row,
  customIcon = null,
  badges = [],
  compact = false,
  width,
  onOpenRemote,
  openLabel,
  onOpen,
}: DeviceRowProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const view = resolveRow(row.spec, row.data, name, onOpenRemote === undefined ? null : t('v2.accessories.remote'))
  const offline = isDeviceOffline(online)
  const arm = useListArm()
  const runner = useRowRunner(deviceId, row.data.tile)
  const failure = useFor(runner.error, TILE_FAILED_MS)
  const [widths, setWidths] = useState<Readonly<Record<string, number>>>({})
  const [column, setColumn] = useState<number | null>(null)
  const measure = useCallback(
    (key: string) => (event: LayoutChangeEvent): void => {
      const width = Math.ceil(event.nativeEvent.layout.width)
      setWidths((prev) => (prev[key] === width ? prev : { ...prev, [key]: width }))
    },
    [],
  )

  const kept = view.fromUnits ? fitUnits(view, compact, width) : compact ? compactRight(view) : null
  const drawnActions = kept === null ? view.actions : view.actions.filter((_, i) => kept.actions[i] === true)
  const drawnStepper = kept === null || kept.stepper ? view.stepper : null
  // "Tap again" is said only beside the button it speaks of: a row narrowed to compact may no longer draw it.
  const listArmed = armedActionOf(arm, deviceId)
  const armedAction = drawnActions.some((a) => a.id === listArmed) ? listArmed : null
  const armed = armedAction === null ? null : t(armCaptionKey(armedAction === 'unlock' ? 'lock.unlock' : armedAction))
  const parts: readonly ShownPart[] =
    armed !== null
      ? [{ text: armed, priority: 0, kind: 'text', tone: 'warning' }]
      : failure !== null
        ? [{ text: failure, priority: 0, kind: 'text', tone: 'danger' }]
        : [
            ...(view.value !== null && !offline ? [{ text: view.value, priority: 0, kind: 'value' as const }] : []),
            ...(offline ? [{ text: t('v2.common.offline'), priority: 0, kind: 'text' as const }] : view.state),
            ...badges.map((text) => ({ text, priority: 0, kind: 'text' as const })),
          ]
  const partWidths = parts.map((p, i) => ({ width: widths[`part-${i}`] ?? 0, priority: p.priority }))
  // Compact: the state is always under the name and keeps what fits the text's own width.
  const head =
    column === null
      ? { stateBelow: compact, shown: parts.map(() => true) }
      : compact
        ? { stateBelow: true, shown: fitParts(partWidths, column) }
        : layoutHead({ available: column, nameWidth: widths['name'] ?? 0, parts: partWidths, gap: HEAD_GAP })
  const measureColumn = (e: LayoutChangeEvent): void => setColumn(Math.floor(e.nativeEvent.layout.width))
  const naturals = drawnActions.map((a) => widths[`action-${a.id}`] ?? 0)
  const slots = drawnActions.length + (drawnStepper === null ? 0 : 1)
  // A stepper that keeps its own least width leaves the buttons less than an equal share.
  const besideStepper = view.fromUnits && drawnStepper !== null ? WIDE_STEPPER_MIN_WIDTH + ACTION_GAP : 0
  const labels =
    column === null ||
    (showsLabels(column, naturals, ACTION_GAP, slots) && showsLabels(column - besideStepper, naturals, ACTION_GAP, besideStepper > 0 ? naturals.length : slots))

  const open = (): void => {
    hapticTap()
    onOpen()
  }
  const press = (action: ActionView): void => {
    if (action.effect.kind === 'open') {
      onOpen()
      return
    }
    if (action.effect.kind === 'remote') {
      onOpenRemote?.({ deviceId: standInOf(deviceId, row.data.tile)?.device ?? deviceId, name: view.name })
      return
    }
    const { effect } = action
    arm.press(armKey(deviceId, action.id), action.confirm !== null, () => void runner.send(effect))
  }
  const step = (stepper: StepperView, to: number): void =>
    void runner.send(
      stepper.controlId === null ? { kind: 'run', action: stepper.action } : { kind: 'control', controlId: stepper.controlId },
      to,
    )

  const paint = tilePaint({ tone: view.tone, lit: view.lit, offline }, colors)
  const nameColor = offline ? colors.foregroundMuted : colors.foreground
  const stateStyle = compact ? styles.stateCompact : head.stateBelow ? styles.stateBelow : styles.state
  const nameStyle = compact ? styles.nameCompact : head.stateBelow ? styles.nameBelow : styles.name
  const state = (
    <Text numberOfLines={1} style={[stateStyle, { color: colors.foregroundMuted }]} testID={`device-row-state-${deviceId}`}>
      {parts.map((part, index) =>
        head.shown[index] === true ? (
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
            {(index > 0 && parts.slice(0, index).some((_, i) => head.shown[i] === true) ? SEPARATOR : '') + part.text}
          </Text>
        ) : null,
      )}
    </Text>
  )
  const nameText = (
    <Text numberOfLines={1} style={[nameStyle, { color: nameColor }]} testID={`device-row-name-${deviceId}`}>
      {view.name}
    </Text>
  )
  const tile = (
    <Pressable
      onPress={open}
      // The head opens the same device: the icon is for the thumb only, so a screen reader meets one button.
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      testID={`device-row-icon-${deviceId}`}
      style={[compact ? styles.tileCompact : styles.tile, { backgroundColor: paint.background }]}
    >
      <CatalogIcon iconKey={customIcon ?? view.iconKey} size={compact ? COMPACT_GLYPH : GLYPH} color={paint.foreground} />
    </Pressable>
  )
  const cardColors = { borderColor: colors.border, backgroundColor: colors.background }
  // The compact Row has no slack beside the state: measure a part in the weight it is drawn in. The two-level Row keeps its measure.
  const strong = compact ? parts.map((p) => p.tone !== undefined || p.kind === 'value') : undefined
  const measureStrip = (
    <RowMeasure deviceId={deviceId} name={view.name} parts={parts.map((p) => p.text)} strong={strong} actions={view.actions} onMeasure={measure} />
  )

  if (compact) {
    return (
      <View style={[styles.cardCompact, cardColors]} testID={`device-row-${deviceId}`}>
        {tile}
        <Pressable
          onPress={open}
          onLayout={measureColumn}
          accessibilityRole="button"
          accessibilityLabel={openLabel}
          testID={`device-row-open-${deviceId}`}
          style={styles.textCompact}
        >
          {nameText}
          {state}
        </Pressable>
        <RowActions
          deviceId={deviceId}
          name={view.name}
          actions={drawnActions}
          stepper={drawnStepper}
          labels={false}
          compact
          disabled={offline}
          pending={runner.pending}
          onPress={press}
          onStep={step}
        />
        {measureStrip}
      </View>
    )
  }

  return (
    <View style={[styles.card, cardColors]} testID={`device-row-${deviceId}`}>
      {tile}
      <View style={styles.column} onLayout={measureColumn}>
        <Pressable
          onPress={open}
          accessibilityRole="button"
          accessibilityLabel={openLabel}
          testID={`device-row-open-${deviceId}`}
          style={head.stateBelow ? styles.headBelow : styles.head}
        >
          {nameText}
          {state}
        </Pressable>
        <RowActions
          deviceId={deviceId}
          name={view.name}
          actions={drawnActions}
          stepper={drawnStepper}
          stepperFirst={view.fromUnits}
          labels={labels}
          disabled={offline}
          pending={runner.pending}
          onPress={press}
          onStep={step}
        />
      </View>
      {measureStrip}
    </View>
  )
})

const styles = StyleSheet.create({
  card: {
    height: ROW_HEIGHT,
    flexDirection: 'row',
    gap: ROW_GAP,
    padding: ROW_PADDING,
    borderWidth: BORDER,
    borderRadius: ROW_RADIUS,
    overflow: 'hidden',
  },
  // The height is a floor: a larger text size grows the row instead of clipping it.
  cardCompact: {
    minHeight: ROW_HEIGHT_COMPACT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: ROW_GAP,
    paddingVertical: COMPACT_PADDING_V,
    paddingHorizontal: SPACING.md,
    borderWidth: BORDER,
    borderRadius: ROW_RADIUS,
    overflow: 'hidden',
  },
  tileCompact: { width: COMPACT_TILE, height: COMPACT_TILE, borderRadius: COMPACT_TILE_RADIUS, alignItems: 'center', justifyContent: 'center' },
  textCompact: { flex: 1, minWidth: 0 },
  nameCompact: { fontSize: TYPOGRAPHY.size.md, lineHeight: COMPACT_NAME_LINE, fontWeight: TYPOGRAPHY.weight.medium },
  stateCompact: { fontSize: TYPOGRAPHY.size.sm, lineHeight: COMPACT_STATE_LINE, fontWeight: TYPOGRAPHY.weight.regular },
  tile: { width: ROW_TILE, alignSelf: 'stretch', borderRadius: RADIUS.xl, alignItems: 'center', justifyContent: 'center' },
  column: { flex: 1, minWidth: 0, justifyContent: 'space-between' },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: HEAD_GAP },
  headBelow: { gap: 0 },
  name: { flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.size.md, lineHeight: 18, fontWeight: TYPOGRAPHY.weight.medium },
  nameBelow: { fontSize: TYPOGRAPHY.size.md, lineHeight: 15, fontWeight: TYPOGRAPHY.weight.medium },
  state: { flexShrink: 0, fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.regular },
  stateBelow: { fontSize: TYPOGRAPHY.size.xs, lineHeight: 11, fontWeight: TYPOGRAPHY.weight.regular },
})
