/** The runs of an appliance, newest first. Drawn only for a device whose model says it runs in cycles. */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Button } from '../../components/ui/Button.js'
import { SkeletonBox } from '../../components/ui/SkeletonBox.js'
import type { Translate } from '../../data/export-format.js'
import { useDateLocale } from '../../lib/date-locale.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { useClock } from '../age.js'
import { PageCard } from '../PageCard.js'
import { runFacts, runTitle } from './run-model.js'
import { useRuns } from './use-past.js'

export function RunsCard({ deviceId }: { readonly deviceId: number }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const language = useDateLocale()
  const now = useClock()
  const query = useRuns(deviceId, true)
  const translate: Translate = (key, opts) => t(key, opts)
  const runs = query.data?.pages.flatMap((page) => page.runs) ?? null
  const note = { color: colors.foregroundMuted }
  return (
    <PageCard title={t('v2.devicePage.run.title')} testID="device-runs">
      {runs === null ? query.isError ? <Text style={[styles.facts, note]}>{t('v2.devicePage.run.unreadable')}</Text> : <SkeletonBox style={styles.placeholder} /> : null}
      {runs?.length === 0 ? <Text style={[styles.facts, note]}>{t('v2.devicePage.run.empty')}</Text> : null}
      {runs?.map((run) => (
        <View key={run.id} style={styles.run} testID={`device-run-${run.id}`}>
          <Text style={[styles.when, { color: colors.foreground }]}>{runTitle(run, now, language, translate)}</Text>
          <Text style={[styles.facts, note]}>{runFacts(run, language, translate)}</Text>
        </View>
      ))}
      {query.hasNextPage ? <Button kind="neutral" label={t('v2.devicePage.history.more')} busy={query.isFetchingNextPage} onPress={() => void query.fetchNextPage()} testID="device-runs-more" /> : null}
    </PageCard>
  )
}

const styles = StyleSheet.create({
  placeholder: { height: 40 },
  run: { gap: SPACING.xs },
  when: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.bold },
  facts: { fontSize: TYPOGRAPHY.size.sm },
})
