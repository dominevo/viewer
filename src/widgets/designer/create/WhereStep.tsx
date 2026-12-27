import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Row } from '../../../components/ui/Row.js'
import { Section } from '../../../components/ui/Section.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../../../theme/tokens.js'
import { WIDGET_PLACES, type WidgetPlace } from '../create-flow.js'
import { systemFamiliesOf, type SystemFamily } from '../../system/system-widget.js'

export interface WhereStepProps {
  readonly place: WidgetPlace
  readonly families: readonly SystemFamily[]
  /** The slots offered; every one when absent. */
  readonly offers?: (family: SystemFamily) => boolean
  /** Tapping a slot picks its place and its format, and goes on. */
  readonly onPick: (place: WidgetPlace, family: SystemFamily) => void
}

/** Step 1: the one slot the widget is made for, under the place it is in. */
export function WhereStep({ place, families, offers = () => true, onPick }: WhereStepProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <View style={styles.root} testID="create-step-where">
      <Text style={[styles.lead, { color: colors.foregroundMuted }]}>{t('v2.widgets.create.where.lead')}</Text>
      {WIDGET_PLACES.map((id) => ({ id, slots: systemFamiliesOf(id).filter(offers) })).map(({ id, slots }) => slots.length === 0 ? null : (
        <Section key={id} title={t(`v2.widgets.create.where.${id}.title`)} testID={`create-place-${id}`}>
          {slots.map((family, index) => (
            <Row
              key={family}
              label={t(`v2.widgets.family.${family}`)}
              description={t(`v2.widgets.create.slot.${family}`)}
              selected={id === place && families.length === 1 && families[0] === family}
              onPress={() => onPick(id, family)}
              last={index === slots.length - 1}
              testID={`create-slot-${id}-${family}`}
            />
          ))}
        </Section>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: SPACING.xl },
  lead: { fontSize: TYPOGRAPHY.size.md },
})
