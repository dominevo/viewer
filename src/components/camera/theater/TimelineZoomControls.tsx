/**
 * TimelineZoomControls — the `−` range `+` of the camera timeline's floating bar, alone, for a plugin
 * `Timeline` (host API 16). Same glass bar, same buttons (`StepButton`), same ladder
 * (`stepZoomIndex`) and range label as {@link TimelineFloatingTools}; it has no menu, Filters or Clips.
 */
import React, { memo } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { hapticTap } from '../../../lib/haptics.js'
import { Minus, Plus } from '../../../lib/icons.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { SPACING } from '../../../theme/tokens.js'
import { GlassSurface } from '../../ui/GlassSurface.js'
import { StepButton } from './TimelineFloatingTools.js'
import { zoomSpanLabel } from './mock-data.js'
import { FLOATING_BAR_HEIGHT, FLOATING_BAR_WORD } from './timeline-scale-tokens.js'
import { stepZoomIndex } from './timeline-zoom-step.js'
import { formatZoomSpan } from './zoom-range-label.js'

/** Points a scroller reserves below its last card so the bar cannot bury it. */
export function zoomControlsBottomInset(): number {
  return SPACING.sm + FLOATING_BAR_HEIGHT + SPACING.sm
}

export interface TimelineZoomControlsProps {
  readonly zoomIndex: number
  readonly onZoomIndexChange: (index: number) => void
}

export const TimelineZoomControls = memo(function TimelineZoomControls({
  zoomIndex,
  onZoomIndexChange,
}: TimelineZoomControlsProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const shorter = stepZoomIndex(zoomIndex, 'shorter')
  const longer = stepZoomIndex(zoomIndex, 'longer')
  const step = (next: number | null): void => {
    if (next === null) return
    hapticTap()
    onZoomIndexChange(next)
  }
  return (
    <View style={styles.layer} pointerEvents="box-none">
      <GlassSurface contentStyle={styles.row} testID="timeline-zoom-controls">
        <StepButton icon={Minus} label={t('v2.theater.zoomShorter')} disabled={shorter === null} onPress={() => step(shorter)} />
        <Text numberOfLines={1} accessibilityLabel={t('v2.theater.zoomRange')} style={[styles.range, { color: colors.foreground }]}>
          {formatZoomSpan(zoomSpanLabel(zoomIndex), t)}
        </Text>
        <StepButton icon={Plus} label={t('v2.theater.zoomLonger')} disabled={longer === null} onPress={() => step(longer)} />
      </GlassSurface>
    </View>
  )
})

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: 0, right: 0, bottom: SPACING.sm, alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', height: FLOATING_BAR_HEIGHT, paddingHorizontal: SPACING.sm, gap: SPACING.xs },
  range: { paddingHorizontal: SPACING.sm, fontSize: FLOATING_BAR_WORD, fontWeight: '700', fontVariant: ['tabular-nums'] },
})
