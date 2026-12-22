/**
 * The Row's second line: the actions in equal widths (icon and words, or the icon alone when the words do not fit),
 * and a slider as a stepper. Buttons only act; a tap that should open the device is the head's.
 */
import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { CatalogIcon } from '../components/CatalogIcon.js'
import { hapticTap } from '../lib/haptics.js'
import { Minus, Plus } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { ICON, RADIUS, SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import type { ActionView, StepperView } from './row-types.js'

export const ACTION_HEIGHT = 30
export const ACTION_GAP = 6
/** The padding either side of an action's content, counted when measuring whether the words fit. */
export const ACTION_PAD = SPACING.md
const PENDING_OPACITY = 0.6
const DISABLED_OPACITY = 0.4

export interface RowActionsProps {
  readonly deviceId: number
  readonly name: string
  readonly actions: readonly ActionView[]
  readonly stepper: StepperView | null
  readonly labels: boolean
  readonly disabled: boolean
  readonly pending: boolean
  readonly onPress: (action: ActionView) => void
  readonly onStep: (stepper: StepperView, to: number) => void
}

export function RowActions({ deviceId, name, actions, stepper, labels, disabled, pending, onPress, onStep }: RowActionsProps): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const blocked = disabled || pending
  const opacity = disabled ? DISABLED_OPACITY : pending ? PENDING_OPACITY : 1
  return (
    <View style={styles.line} testID={`device-row-actions-${deviceId}`}>
      {actions.map((action) => (
        <Pressable
          key={action.id}
          disabled={blocked}
          onPress={() => {
            hapticTap()
            onPress(action)
          }}
          accessibilityRole="button"
          accessibilityLabel={t('v2.deviceRow.actionFor', { action: action.label, device: name })}
          accessibilityState={{ disabled: blocked }}
          testID={`device-row-action-${deviceId}-${action.id}`}
          style={[styles.button, { backgroundColor: colors.surfaceHover, opacity }]}
        >
          <CatalogIcon iconKey={action.iconKey} size={ICON.md} color={colors.foreground} />
          {labels ? (
            <Text numberOfLines={1} style={[styles.label, { color: colors.foreground }]}>
              {action.label}
            </Text>
          ) : null}
        </Pressable>
      ))}
      {stepper !== null ? (
        <View style={[styles.stepper, { backgroundColor: colors.surfaceHover, opacity }]} testID={`device-row-stepper-${deviceId}`}>
          <StepButton
            testID={`device-row-stepper-minus-${deviceId}`}
            label={t('v2.deviceRow.decrease', { device: name })}
            disabled={blocked || stepper.minusTo === null}
            onPress={() => stepper.minusTo !== null && onStep(stepper, stepper.minusTo)}
          >
            <Minus size={ICON.md} color={colors.foreground} />
          </StepButton>
          <Text numberOfLines={1} style={[styles.label, { color: colors.foreground }]} testID={`device-row-stepper-value-${deviceId}`}>
            {stepper.text}
          </Text>
          <StepButton
            testID={`device-row-stepper-plus-${deviceId}`}
            label={t('v2.deviceRow.increase', { device: name })}
            disabled={blocked || stepper.plusTo === null}
            onPress={() => stepper.plusTo !== null && onStep(stepper, stepper.plusTo)}
          >
            <Plus size={ICON.md} color={colors.foreground} />
          </StepButton>
        </View>
      ) : null}
    </View>
  )
}

function StepButton({
  testID,
  label,
  disabled,
  onPress,
  children,
}: {
  readonly testID: string
  readonly label: string
  readonly disabled: boolean
  readonly onPress: () => void
  readonly children: React.ReactNode
}): React.JSX.Element {
  return (
    <Pressable
      disabled={disabled}
      onPress={() => {
        hapticTap()
        onPress()
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      testID={testID}
      style={[styles.step, disabled ? styles.stepOff : null]}
    >
      {children}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', gap: ACTION_GAP, height: ACTION_HEIGHT },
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
  label: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
  stepper: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: RADIUS.lg },
  step: { width: 34, height: ACTION_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  stepOff: { opacity: DISABLED_OPACITY },
})
