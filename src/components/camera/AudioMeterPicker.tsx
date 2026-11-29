/**
 * AudioMeterPicker — the inline position picker for the audio meter: a centred
 * card over the player (dismissed by tapping the scrim). The meter itself is
 * drawn by the embed; a tap on it posts an `overlay-press` intent
 * (`live/embed-player-messages`) and the host opens this, so the picker stays
 * native and writes the same overlay document the panel edits.
 */
import React from 'react'
import { View, Pressable, Text, StyleSheet } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING, RADIUS } from '../../theme/tokens.js'
import { OverlayPositionPicker } from './overlay/OverlayPositionPicker.js'
import { type OverlayPosition } from './overlay/overlay-position.js'

interface AudioMeterPickerProps {
  readonly position: OverlayPosition
  readonly onPick: (next: OverlayPosition) => void
  readonly onClose: () => void
}

/** The inline position picker: a centred card over the player (dismissed by
 *  tapping the scrim). Mounted by the host above the player. */
export function AudioMeterPicker({ position, onPick, onClose }: AudioMeterPickerProps) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <View style={styles.pickerOverlay}>
      <Pressable
        style={StyleSheet.absoluteFill}
        accessibilityRole="button"
        accessibilityLabel={t('v2.cameraDetail.close')}
        onPress={onClose}
      />
      <View style={[styles.pickerCard, { backgroundColor: colors.backgroundElevated, borderColor: colors.border }]}>
        <Text style={[styles.pickerTitle, { color: colors.foreground }]}>
          {t('v2.cameraMenu.audioLevel')}
        </Text>
        <OverlayPositionPicker value={position} onChange={onPick} allowOff cellSize={34} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  pickerOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.lg,
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.lg,
    alignItems: 'center',
    gap: SPACING.xs,
  },
  pickerTitle: {
    fontSize: 13,
    fontWeight: '600',
  },
})
