/** Who did what with a device: the days, a row per operation that opens its details, one person at a time, and more on asking. */
import React, { useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Button } from '../../components/ui/Button.js'
import { EmptyState } from '../../components/ui/EmptyState.js'
import { FilterChips } from '../../components/ui/FilterChips.js'
import { SkeletonBox } from '../../components/ui/SkeletonBox.js'
import type { Translate } from '../../data/export-format.js'
import { useIsAdmin } from '../../data/use-me.js'
import { useDateLocale } from '../../lib/date-locale.js'
import { ChevronDown, ChevronUp, History, TriangleAlert } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { ICON, RADIUS, SPACING, TABULAR, TYPOGRAPHY } from '../../theme/tokens.js'
import { useClock } from '../age.js'
import { PageCard } from '../PageCard.js'
import { mergeOperations, operationDays, peopleOf, type OperationView } from './operation-model.js'
import { useActorNames, useOperations } from './use-past.js'

const EVERYONE = 'everyone'
const DAY_PLACEHOLDER = 180

export function OperationsView({ deviceId }: { readonly deviceId: number }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const language = useDateLocale()
  const now = useClock()
  const technical = useIsAdmin()
  const query = useOperations(deviceId)
  const [chosen, setChosen] = useState<string | null>(null)
  const operations = useMemo(() => mergeOperations((query.data?.pages ?? []).map((page) => page.operations)), [query.data])
  const names = useActorNames(operations)
  const translate: Translate = (key, opts) => t(key, opts)

  if (query.data === undefined) {
    if (!query.isError) return <SkeletonBox style={styles.placeholder} />
    return (
      <EmptyState
        fill={false}
        tone="danger"
        icon={TriangleAlert}
        title={t('v2.devicePage.history.unreadable')}
        action={{ label: t('common.retry'), onPress: () => void query.refetch(), testID: 'device-operations-retry' }}
        testID="device-operations-error"
      />
    )
  }
  if (operations.length === 0 && !query.hasNextPage) return <EmptyState fill={false} icon={History} title={t('v2.devicePage.history.empty')} testID="device-operations-empty" />

  const people = peopleOf(operations, translate)
  const person = people.some((p) => p.key === chosen) ? chosen : null
  const days = operationDays(operations, person, { t: translate, language, now, names, technical })
  return (
    <View style={styles.list} testID="device-operations">
      {people.length === 0 ? null : (
        <FilterChips
          mode="single"
          options={[{ id: EVERYONE, label: t('v2.devicePage.history.everyone') }, ...people.map((p) => ({ id: p.key, label: p.label }))]}
          selected={[person ?? EVERYONE]}
          onChange={([key]) => setChosen(key === undefined || key === EVERYONE ? null : key)}
          testID="device-operations-people"
        />
      )}
      {days.map((day) => (
        <PageCard key={day.key} title={day.label} testID="device-operations-day">
          {day.rows.map((row, index) => (
            <OperationRow key={row.id} row={row} first={index === 0} />
          ))}
        </PageCard>
      ))}
      {query.isFetchNextPageError ? (
        <Text accessibilityRole="alert" style={[styles.more, { color: colors.danger }]}>
          {t('v2.devicePage.history.moreFailed')}
        </Text>
      ) : null}
      {query.hasNextPage ? (
        <Button size="xl" kind="neutral" label={t('v2.devicePage.history.more')} busy={query.isFetchingNextPage} onPress={() => void query.fetchNextPage()} testID="device-operations-more" />
      ) : null}
    </View>
  )
}

function OperationRow({ row, first }: { readonly row: OperationView; readonly first: boolean }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [open, setOpen] = useState(false)
  const Chevron = open ? ChevronUp : ChevronDown
  return (
    <View style={first ? null : [styles.next, { borderTopColor: colors.border }]}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={styles.row} testID={`device-operation-${row.id}`}>
        <Text style={[styles.time, TABULAR, { color: colors.foregroundMuted }]}>{row.time}</Text>
        <View style={styles.words}>
          <Text style={[styles.what, { color: colors.foreground }]}>{row.what}</Text>
          <Text style={[styles.who, { color: colors.foregroundMuted }]}>
            {row.failed ? <Text style={{ color: colors.danger }}>{`${t('v2.devicePage.history.outcome.failed')} · `}</Text> : null}
            {row.who}
          </Text>
        </View>
        <Chevron size={ICON.md} color={colors.foreground} />
      </Pressable>
      {open ? (
        <View style={[styles.details, { backgroundColor: colors.surfaceHover }]} testID={`device-operation-details-${row.id}`}>
          {row.details.map((detail) => (
            <View key={detail.label} style={styles.detail}>
              <Text style={[styles.detailLabel, { color: colors.foregroundMuted }]}>{detail.label}</Text>
              <Text style={[styles.detailValue, { color: colors.foreground }]}>{detail.value}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  list: { gap: SPACING.xl },
  placeholder: { height: DAY_PLACEHOLDER, borderRadius: RADIUS.xl },
  next: { borderTopWidth: 1, paddingTop: SPACING.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xl },
  time: { minWidth: 40, fontSize: TYPOGRAPHY.size.sm },
  words: { flex: 1, gap: SPACING.xs },
  what: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.bold },
  who: { fontSize: TYPOGRAPHY.size.sm },
  details: { borderRadius: RADIUS.lg, padding: SPACING.lg, marginTop: SPACING.lg, gap: SPACING.md },
  detail: { flexDirection: 'row', gap: SPACING.lg },
  detailLabel: { width: 80, fontSize: TYPOGRAPHY.size.sm },
  detailValue: { flex: 1, fontSize: TYPOGRAPHY.size.sm },
  more: { fontSize: TYPOGRAPHY.size.sm },
})
