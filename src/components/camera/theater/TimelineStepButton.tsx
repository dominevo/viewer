/**
 * TimelineStepButton — the round glass `−` / `+` of the timeline's range control. Shared by the camera
 * timeline's floating bar and the plugin timeline's zoom controls, so the two look the same.
 */
import React from 'react'
import { StyleSheet } from 'react-native'

import type { LucideIcon } from '../../../lib/icons.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { GlassPressable } from '../../ui/GlassButton.js'
import { FLOATING_BAR_GLYPH, FLOATING_BAR_HEIGHT, TOUCH_FLOOR } from './timeline-scale-tokens.js'

const TOOL_ICON_PX = FLOATING_BAR_GLYPH
const TOOL_HIT_SLOP = Math.ceil((TOUCH_FLOOR - FLOATING_BAR_HEIGHT) / 2)

export interface StepButtonProps {
  readonly icon: LucideIcon
  readonly label: string
  readonly disabled: boolean
  readonly onPress: () => void
}

export function StepButton({ icon: Icon, label, disabled, onPress }: StepButtonProps) {
  const { colors } = useTheme()
  return (
    <GlassPressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={TOOL_HIT_SLOP}
      label={label}
      style={[styles.segment, { opacity: disabled ? 0.35 : 1 }]}
    >
      <Icon size={TOOL_ICON_PX} color={colors.foreground} />
    </GlassPressable>
  )
}

const styles = StyleSheet.create({
  segment: {
    minWidth: FLOATING_BAR_HEIGHT,
    height: FLOATING_BAR_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: FLOATING_BAR_HEIGHT / 2,
  },
})
