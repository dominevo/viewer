import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { CatalogIcon } from '../../components/CatalogIcon.js'
import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { useAdminVerdict } from '../../data/use-me.js'
import { useTheme } from '../../theme/theme-provider.js'
import { ICON, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { SYSTEM_ICONS, needsAdmin, systemViewsFor, type SystemFamily, type SystemView } from './system-widget.js'

export interface SystemViewsSectionProps {
  readonly family: SystemFamily
  /** Tapping one picks it and goes on. */
  readonly onPick: (view: SystemView) => void
}

/** The system widgets a slot can show. The hub answers some of them to administrators only: anybody else is told, not offered. */
export function SystemViewsSection({ family, onPick }: SystemViewsSectionProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const verdict = useAdminVerdict()
  const offered = systemViewsFor(family, verdict === 'admin')
  const hidden = verdict !== 'admin' && systemViewsFor(family, true).some(needsAdmin)
  return (
    <Section title={t('v2.widgets.system.section')} testID="create-system">
      {offered.map((view, index) => (
        <Row
          key={view}
          leading={<CatalogIcon iconKey={SYSTEM_ICONS[view]} size={ICON.lg} color={colors.foregroundMuted} />}
          label={t(`v2.widgets.system.view.${view}.title`)}
          description={t(`v2.widgets.system.view.${view}.detail`)}
          onPress={() => onPick(view)}
          last={!hidden && index === offered.length - 1}
          testID={`create-system-${view}`}
        />
      ))}
      {hidden ? (
        <View style={styles.note}>
          <Text style={[styles.text, { color: colors.foregroundMuted }]} testID="create-system-admin-note">
            {t(verdict === 'not-admin' ? 'v2.widgets.system.adminOnly' : 'v2.widgets.system.adminUnknown')}
          </Text>
        </View>
      ) : null}
    </Section>
  )
}

const styles = StyleSheet.create({
  note: { padding: SPACING.lg },
  text: { fontSize: TYPOGRAPHY.size.sm },
})
