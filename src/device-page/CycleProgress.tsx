/** How far the cycle of an appliance is, as a bar under the headline (planning#1422). */
import React, { useState } from 'react'
import { View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { ProgressStrip } from '../components/ui/ProgressStrip.js'
import { tilePaint } from '../device-levels/row-paint.js'
import type { DeviceTone } from '../hero/device-tone.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING } from '../theme/tokens.js'

export function CycleProgress({ percent, tone }: { readonly percent: number; readonly tone: DeviceTone }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [width, setWidth] = useState(0)
  const fill = tilePaint({ tone: tone === 'muted' ? 'primary' : tone, lit: true, offline: false }, colors).background
  return (
    <View
      testID="device-page-progress"
      accessibilityRole="progressbar"
      accessibilityLabel={t('v2.devicePage.appliance.progress')}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(percent) }}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
    >
      <ProgressStrip progress={{ kind: 'known', fraction: percent / 100 }} width={width} color={fill} trackColor={colors.surfaceHover} height={SPACING.sm} />
    </View>
  )
}
