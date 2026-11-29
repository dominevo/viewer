/**
 * CameraNameTag — the ONE camera-name pill drawn over a picture: a glass
 * surface (OPAQUE: `GlassSurface opaque`, so the label never blends into the frame, whatever the platform glass does), the
 * status dot (or the moon of a sleeping battery camera) and the name.
 *
 * Mounted by the single-camera screen and by every grid tile through the
 * overlay layer's `name` slot, so the two cannot drift apart.
 */
import React from 'react'
import { StyleSheet, Text } from 'react-native'

import { Moon } from '../../../lib/icons.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { SPACING } from '../../../theme/tokens.js'
import { GlassSurface } from '../../ui/GlassSurface.js'
import { CameraStatusDot } from '../CameraStatusDot.js'

interface CameraNameTagProps {
  readonly deviceId: number
  readonly name: string
  readonly online: boolean
  readonly disabled: boolean
  /** A battery camera asleep: the moon replaces the dot. */
  readonly sleeping?: boolean
  /** Extra trailing content (a tile's switched-off badge). */
  readonly children?: React.ReactNode
}

export function CameraNameTag({
  deviceId,
  name,
  online,
  disabled,
  sleeping = false,
  children,
}: CameraNameTagProps) {
  const { colors } = useTheme()
  return (
    <GlassSurface contentStyle={styles.row} pointerEvents="none" opaque>
      {sleeping && !disabled ? (
        <Moon size={12} color={colors.foreground} />
      ) : (
        <CameraStatusDot deviceId={deviceId} online={online} disabled={disabled} size={9} />
      )}
      <Text style={[styles.text, { color: colors.foreground }]} numberOfLines={1}>
        {name}
      </Text>
      {children}
    </GlassSurface>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm + SPACING.xs,
    paddingHorizontal: SPACING.md + SPACING.xs,
    paddingVertical: SPACING.sm + 1, // ui-check-ok: the pill's pre-existing 5 pt rhythm
  },
  text: {
    fontSize: 13,
    fontWeight: '600',
  },
})
