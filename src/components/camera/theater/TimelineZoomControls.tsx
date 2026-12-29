/**
 * TimelineZoomControls — the `−` range `+` of the camera timeline's floating bar, alone, for a plugin
 * `Timeline` (host API 16). Same glass bar (`GlassActionBar`), same buttons, same ladder
 * (`stepZoomIndex`) and range label as {@link TimelineFloatingTools}; it has no menu, Filters or Clips.
 */
import React, { memo } from 'react'
import { StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Minus, Plus } from '../../../lib/icons.js'
import { SPACING } from '../../../theme/tokens.js'
import { GlassActionBar } from '../../ui/GlassActionBar.js'
import { zoomSpanLabel } from '../../../timeline/zoom-levels.js'
import { FLOATING_BAR_HEIGHT } from '../../../timeline/timeline-scale-tokens.js'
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
  const shorter = stepZoomIndex(zoomIndex, 'shorter')
  const longer = stepZoomIndex(zoomIndex, 'longer')
  const step = (next: number | null): void => {
    if (next === null) return
    onZoomIndexChange(next)
  }
  return (
    <View style={styles.layer} pointerEvents="box-none">
      <GlassActionBar
        testID="timeline-zoom-controls"
        shadow
        items={[
          { id: 'shorter', icon: Minus, label: t('v2.theater.zoomShorter'), disabled: shorter === null, onPress: () => step(shorter) },
          { id: 'range', readout: formatZoomSpan(zoomSpanLabel(zoomIndex), t), label: t('v2.theater.zoomRange') },
          { id: 'longer', icon: Plus, label: t('v2.theater.zoomLonger'), disabled: longer === null, onPress: () => step(longer) },
        ]}
      />
    </View>
  )
})

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: 0, right: 0, bottom: SPACING.sm, alignItems: 'center' },
})
