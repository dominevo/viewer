/**
 * The Row's actions. Regular (two levels): a line of equal widths, icon and words (or the icon alone when the words
 * do not fit), the stepper last. Compact (one line): the stepper first, then the buttons with their icon only, more
 * than one joined in a group. Buttons only act; a tap that should open the device is the head's.
 */
import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { CatalogIcon } from '../components/CatalogIcon.js'
import { hapticTap } from '../lib/haptics.js'
import { Minus, Plus, RemoteControl } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { ICON, RADIUS, SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import type { ActionView, StepperView } from './row-types.js'

export const ACTION_HEIGHT = 30
export const ACTION_GAP = 6
/** The padding either side of an action's content, counted when measuring whether the words fit. */
export const ACTION_PAD = SPACING.md
/** A compact action: a square of this side. */
export const COMPACT_ACTION = 36
const COMPACT_RADIUS = 10
const COMPACT_STEP_WIDTH = 28
/** The stepper's value keeps this much, so `0%` and `60%` leave the buttons where they are. */
const COMPACT_VALUE_MIN_WIDTH = 32
/** A compact stepper takes at least this much. */
export const STEPPER_MIN_WIDTH = COMPACT_STEP_WIDTH * 2 + COMPACT_VALUE_MIN_WIDTH
/** A two-level stepper that leads its row: room for `100%`, which is never cut. */
const WIDE_VALUE_MIN_WIDTH = 40
export const WIDE_STEPPER_MIN_WIDTH = COMPACT_STEP_WIDTH * 2 + WIDE_VALUE_MIN_WIDTH
const STEP_WIDTH = 34
const PENDING_OPACITY = 0.6
export const DISABLED_OPACITY = 0.4

/**
 * What a compact control takes of a touch: taller than the 36 pt it paints. It is a real size, not a `hitSlop` (the
 * web build has none, and a parent as tall as the paint would clip one); the overhang is taken back with a negative
 * margin, so nothing drawn moves, and it stays inside the 52 pt row.
 */
const COMPACT_TOUCH_HEIGHT = 44
const COMPACT_TOUCH_OVERHANG = (COMPACT_TOUCH_HEIGHT - COMPACT_ACTION) / 2
/**
 * A step also takes half the gap on its outer side, never more: the other half is the neighbour's. Inwards it ends
 * at the value, and buttons joined in a group touch, so those stay 36 wide.
 */
const COMPACT_STEP_REACH = ACTION_GAP / 2

export interface RowActionsProps {
  readonly deviceId: number
  readonly name: string
  readonly actions: readonly ActionView[]
  readonly stepper: StepperView | null
  /** Regular only: the buttons keep their words. A compact row never draws them. */
  readonly labels: boolean
  readonly compact?: boolean
  /** Regular only: the stepper leads and never gets narrower than its value needs (a row made of the tile's units). */
  readonly stepperFirst?: boolean
  readonly disabled: boolean
  readonly pending: boolean
  readonly onPress: (action: ActionView) => void
  readonly onStep: (stepper: StepperView, to: number) => void
}

export function RowActions({
  deviceId,
  name,
  actions,
  stepper,
  labels,
  compact = false,
  stepperFirst = false,
  disabled,
  pending,
  onPress,
  onStep,
}: RowActionsProps): React.JSX.Element {
  const { colors } = useTheme()
  const blocked = disabled || pending
  const opacity = disabled ? DISABLED_OPACITY : pending ? PENDING_OPACITY : 1
  const fill = { backgroundColor: colors.surfaceHover, opacity }
  const joined = compact && actions.length > 1
  const button = (action: ActionView): React.JSX.Element => (
    <ActionButton
      key={action.id}
      deviceId={deviceId}
      name={name}
      action={action}
      labels={labels && !compact}
      // The remote opens on this phone: a send on its way does not hold it back.
      blocked={action.effect.kind === 'remote' ? disabled : blocked}
      onPress={onPress}
      look={!compact ? 'regular' : joined ? 'joined' : 'compact'}
      fill={fill}
    />
  )
  const buttons = actions.map(button)
  const steps =
    stepper === null ? null : (
      <View style={[compact ? styles.stepperCompact : styles.stepper, stepperFirst ? styles.stepperWide : null, fill]} testID={`device-row-stepper-${deviceId}`}>
        <StepButton deviceId={deviceId} name={name} direction="minus" stepper={stepper} blocked={blocked} compact={compact} onStep={onStep} />
        <Text
          numberOfLines={1}
          style={[styles.label, compact ? styles.valueCompact : stepperFirst ? styles.valueWide : null, { color: colors.foreground }]}
          testID={`device-row-stepper-value-${deviceId}`}
        >
          {stepper.text}
        </Text>
        <StepButton deviceId={deviceId} name={name} direction="plus" stepper={stepper} blocked={blocked} compact={compact} onStep={onStep} />
      </View>
    )
  if (!compact) {
    return (
      <View style={styles.line} testID={`device-row-actions-${deviceId}`}>
        {stepperFirst ? steps : null}
        {actionRuns(actions).map((run) =>
          // The parts of one control (a fan's two oscillation switches) are drawn together and share one slot.
          run[0]?.group == null ? (
            run.map(button)
          ) : (
            <View key={run[0].group} style={[styles.together, { flex: run.length }]} testID={`device-row-group-${deviceId}-${run[0].group}`}>
              {run.map(button)}
            </View>
          ),
        )}
        {stepperFirst ? null : steps}
      </View>
    )
  }
  return (
    <View style={styles.lineCompact} testID={`device-row-actions-${deviceId}`}>
      {steps}
      {joined ? (
        <View style={[compactActions.group, fill]} testID={`device-row-action-group-${deviceId}`}>
          {buttons}
        </View>
      ) : (
        buttons
      )}
    </View>
  )
}

interface ActionButtonProps {
  readonly deviceId: number
  readonly name: string
  readonly action: ActionView
  readonly labels: boolean
  readonly blocked: boolean
  readonly onPress: (action: ActionView) => void
  /** `compact` paints its own 36 pt box inside its touch area; `joined` is painted by the group around it. */
  readonly look: ActionLook
  readonly fill: ActionFill
}

type ActionLook = 'regular' | 'compact' | 'joined'

interface ActionFill {
  readonly backgroundColor: string
  readonly opacity: number
}

/** The actions in order, those of one control side by side kept in one run. */
function actionRuns(actions: readonly ActionView[]): readonly (readonly ActionView[])[] {
  const runs: ActionView[][] = []
  for (const action of actions) {
    const last = runs[runs.length - 1]
    if (action.group !== null && last !== undefined && last[0]?.group === action.group) last.push(action)
    else runs.push([action])
  }
  return runs
}

/**
 * What a disabled button inside a group adds to the group's own opacity so that the two together are the disabled
 * look, once: nothing when the group is already that dim (an offline row), the rest otherwise.
 */
export function joinedDim(groupOpacity: number): number {
  return groupOpacity <= DISABLED_OPACITY ? 1 : DISABLED_OPACITY / groupOpacity
}

function ActionButton({ deviceId, name, action, labels, blocked, onPress, look, fill }: ActionButtonProps): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const off = blocked || action.disabled
  // A switch that is on is painted in the primary colour, on the two-level row only: a compact row draws no switch
  // (`onCompactRow`), so nothing there is ever painted selected.
  const on = look === 'regular' && action.selected
  const ink = on ? colors.primaryForeground : colors.foreground
  // An action the hub offers disabled is dimmed once: its own dimming replaces the row's, it never multiplies it.
  const own = {
    backgroundColor: on ? colors.primary : fill.backgroundColor,
    opacity: action.disabled ? DISABLED_OPACITY : fill.opacity,
  }
  const icon =
    action.effect.kind === 'remote' ? <RemoteControl size={ICON.md} color={ink} /> : <CatalogIcon iconKey={action.iconKey} size={ICON.md} color={ink} />
  return (
    <Pressable
      disabled={off}
      onPress={() => {
        hapticTap()
        onPress(action)
      }}
      accessibilityRole="button"
      accessibilityLabel={t('v2.deviceRow.actionFor', { action: action.label, device: name })}
      accessibilityState={{ disabled: off, selected: action.selected }}
      testID={`device-row-action-${deviceId}-${action.id}`}
      style={
        look === 'regular'
          ? [styles.button, own]
          : // Joined buttons are painted (and dimmed) by their group: a disabled one only brings the total to the disabled look.
            [compactActions.touchCompact, look === 'joined' && action.disabled ? { opacity: joinedDim(fill.opacity) } : null]
      }
    >
      {look === 'compact' ? (
        <View style={[styles.boxCompact, own]} testID={`device-row-action-box-${deviceId}-${action.id}`}>
          {icon}
        </View>
      ) : (
        icon
      )}
      {labels ? (
        <Text numberOfLines={1} style={[styles.label, { color: ink }]}>
          {action.label}
        </Text>
      ) : null}
    </Pressable>
  )
}

interface StepButtonProps {
  readonly deviceId: number
  readonly name: string
  readonly direction: 'minus' | 'plus'
  readonly stepper: StepperView
  readonly blocked: boolean
  readonly compact: boolean
  readonly onStep: (stepper: StepperView, to: number) => void
}

function StepButton({ deviceId, name, direction, stepper, blocked, compact, onStep }: StepButtonProps): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const to = direction === 'minus' ? stepper.minusTo : stepper.plusTo
  const disabled = blocked || to === null
  const Glyph = direction === 'minus' ? Minus : Plus
  return (
    <Pressable
      disabled={disabled}
      onPress={() => {
        hapticTap()
        if (to !== null) onStep(stepper, to)
      }}
      accessibilityRole="button"
      accessibilityLabel={t(direction === 'minus' ? 'v2.deviceRow.decrease' : 'v2.deviceRow.increase', { device: name })}
      accessibilityState={{ disabled }}
      testID={`device-row-stepper-${direction}-${deviceId}`}
      style={[
        compact ? [styles.stepCompact, direction === 'minus' ? styles.stepReachLeft : styles.stepReachRight] : styles.step,
        disabled ? styles.stepOff : null,
      ]}
    >
      <Glyph size={ICON.md} color={colors.foreground} />
    </Pressable>
  )
}

/** Buttons joined at the right of a compact row; `IconGroup` draws the same for commands that are not a device's. */
export const compactActions = StyleSheet.create({
  group: { flexDirection: 'row', alignItems: 'center', height: COMPACT_ACTION, borderRadius: COMPACT_RADIUS },
  touchCompact: {
    width: COMPACT_ACTION,
    height: COMPACT_TOUCH_HEIGHT,
    marginVertical: -COMPACT_TOUCH_OVERHANG,
    alignItems: 'center',
    justifyContent: 'center',
  },
})

const styles = StyleSheet.create({
  line: { flexDirection: 'row', gap: ACTION_GAP, height: ACTION_HEIGHT },
  lineCompact: { flexDirection: 'row', alignItems: 'center', gap: ACTION_GAP, flexShrink: 0 },
  button: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: ACTION_GAP,
    paddingHorizontal: ACTION_PAD,
    borderRadius: RADIUS.lg,
  },
  boxCompact: {
    width: COMPACT_ACTION,
    height: COMPACT_ACTION,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: COMPACT_RADIUS,
  },
  together: { flexDirection: 'row', gap: 1, minWidth: 0 },
  label: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
  valueCompact: { minWidth: COMPACT_VALUE_MIN_WIDTH, textAlign: 'center' },
  valueWide: { minWidth: WIDE_VALUE_MIN_WIDTH, flexShrink: 0, textAlign: 'center' },
  stepper: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: RADIUS.lg },
  stepperCompact: { minHeight: COMPACT_ACTION, flexDirection: 'row', alignItems: 'center', borderRadius: COMPACT_RADIUS },
  stepperWide: { minWidth: WIDE_STEPPER_MIN_WIDTH },
  step: { width: STEP_WIDTH, minWidth: COMPACT_STEP_WIDTH, flexShrink: 1, height: ACTION_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  stepCompact: {
    width: COMPACT_STEP_WIDTH + COMPACT_STEP_REACH,
    height: COMPACT_TOUCH_HEIGHT,
    marginVertical: -COMPACT_TOUCH_OVERHANG,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // The reach is padding, so the glyph stays in the middle of the 28 pt it had, and a margin takes it back.
  stepReachLeft: { marginLeft: -COMPACT_STEP_REACH, paddingLeft: COMPACT_STEP_REACH },
  stepReachRight: { marginRight: -COMPACT_STEP_REACH, paddingRight: COMPACT_STEP_REACH },
  stepOff: { opacity: DISABLED_OPACITY },
})
