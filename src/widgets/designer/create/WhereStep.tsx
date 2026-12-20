import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Row } from '../../../components/ui/Row.js'
import { Section } from '../../../components/ui/Section.js'
import { Home, Lock, Watch } from '../../../lib/icons.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../../../theme/tokens.js'
import { WIDGET_PLACES, type WidgetPlace } from '../create-flow.js'

const PLACE_ICONS = { home: Home, lock: Lock, watch: Watch } as const

export interface WhereStepProps {
  readonly place: WidgetPlace
  /** Tapping a place picks it and goes on. */
  readonly onPick: (place: WidgetPlace) => void
}

/** Step 1: where the widget lives. */
export function WhereStep({ place, onPick }: WhereStepProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <View style={styles.root} testID="create-step-where">
      <Text style={[styles.lead, { color: colors.foregroundMuted }]}>{t('v2.widgets.create.where.lead')}</Text>
      <Section>
        {WIDGET_PLACES.map((id, index) => (
          <Row
            key={id}
            icon={PLACE_ICONS[id]}
            label={t(`v2.widgets.create.where.${id}.title`)}
            description={t(`v2.widgets.create.where.${id}.detail`)}
            selected={id === place}
            onPress={() => onPick(id)}
            last={index === WIDGET_PLACES.length - 1}
            testID={`create-place-${id}`}
          />
        ))}
      </Section>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: SPACING.lg },
  lead: { fontSize: TYPOGRAPHY.size.md },
})
