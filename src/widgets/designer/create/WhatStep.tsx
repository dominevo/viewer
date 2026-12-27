import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Row } from '../../../components/ui/Row.js'
import { Section } from '../../../components/ui/Section.js'
import { Camera, ChartLine, Gauge, Hash, List, Power } from '../../../lib/icons.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../../../theme/tokens.js'
import { SystemViewsSection } from '../../system/SystemViewsSection.js'
import type { SystemFamily, SystemView } from '../../system/system-widget.js'
import type { WidgetFamily, WidgetPlace, WidgetType } from '../create-flow.js'
import { typesFor } from '../slot-styles.js'

const TYPE_ICONS = { value: Hash, gauge: Gauge, line: ChartLine, control: Power, camera: Camera, list: List } as const

export interface WhatStepProps {
  readonly place: WidgetPlace
  readonly families: readonly WidgetFamily[]
  readonly type: WidgetType
  /** Tapping a type picks it and goes on. */
  readonly onPick: (type: WidgetType) => void
  /** The slot a system widget would fill; the large square shows nothing else. */
  readonly systemFamily?: SystemFamily | undefined
  readonly onPickSystem: (view: SystemView) => void
}

/** Step 2: what the widget shows. A slot offers only the types it can draw (a camera picture is Home Screen only, a chart needs more than one line). */
export function WhatStep({ place, families, type, onPick, systemFamily, onPickSystem }: WhatStepProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const offered = systemFamily === 'large' ? [] : typesFor(families)
  return (
    <View style={styles.root} testID="create-step-what">
      <Text style={[styles.lead, { color: colors.foregroundMuted }]}>{t(`v2.widgets.create.what.lead.${place}`)}</Text>
      {offered.length === 0 ? null : <Section>
        {offered.map((id, index) => (
          <Row
            key={id}
            icon={TYPE_ICONS[id]}
            label={t(`v2.widgets.create.type.${id}.title`)}
            description={t(`v2.widgets.create.type.${id}.detail`)}
            selected={id === type}
            onPress={() => onPick(id)}
            last={index === offered.length - 1}
            testID={`create-type-${id}`}
          />
        ))}
      </Section>}
      {systemFamily === undefined ? null : <SystemViewsSection family={systemFamily} onPick={onPickSystem} />}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: SPACING.lg },
  lead: { fontSize: TYPOGRAPHY.size.md },
})
