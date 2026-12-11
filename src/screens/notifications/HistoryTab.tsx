/**
 * HistoryTab — the Notification Center's default section: the deliveries that
 * were sent to the caller, newest first (planning#1071).
 *
 * Every viewer sees their own. A confirmed administrator also gets a
 * Mine / Everyone selector (default Mine); only then is `allUsers` sent.
 * Loading, failed and empty are three different screens (D315): a read that
 * failed never reads as "no deliveries". Older rows load on demand.
 */
import React, { useMemo, useState } from 'react'
import { ActivityIndicator, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { HistoryPreview } from '../../components/notifications/HistoryPreview.js'
import { deliveryStatusColor, useMinuteClock } from '../../components/notifications/RuleLastRunRow.js'
import { deliveryStatusKey } from '../../components/notifications/rule-last-run.js'
import { isStateSummaryHistoryRow } from '../../components/notifications/system-event-delivery.js'
import { Button } from '../../components/ui/Button.js'
import { EmptyState, ErrorState } from '../../components/ui/EmptyState.js'
import { SegmentedControl } from '../../components/ui/SegmentedControl.js'
import { useDeviceCatalogue } from '../../accessories/use-device-catalogue.js'
import { capturedLabel, capturedStamp } from '../../data/nc-artifact-format.js'
import type { NcHistoryEntry } from '@dominevo/types'
import { historyRowBody, historyRowTitle } from '../../data/nc-history.js'
import { useCameras } from '../../data/use-cameras.js'
import { useAdminVerdict } from '../../data/use-me.js'
import { useNcHistory } from '../../data/use-nc-history.js'
import { useNcTargetKinds, useNcTargets } from '../../data/use-notification-center.js'
import type { Target, TargetKind } from '../../data/notification-center.js'
import { History } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING } from '../../theme/tokens.js'

type Scope = 'mine' | 'everyone'

export function HistoryTab({ visible }: { readonly visible: boolean }) {
  const { t } = useTranslation()
  const verdict = useAdminVerdict()
  const isAdmin = verdict === 'admin'
  const [scope, setScope] = useState<Scope>('mine')
  const feed = useNcHistory(isAdmin && scope === 'everyone', visible)
  const cameras = useCameras({ includeHidden: true })
  const catalogue = useDeviceCatalogue(true)
  const nowMs = useMinuteClock()
  const targets = useNcTargets()
  const kindsQuery = useNcTargetKinds()
  const targetById = useMemo<ReadonlyMap<string, Target>>(
    () => new Map((targets.data ?? []).map((tg): readonly [string, Target] => [tg.id, tg])),
    [targets.data],
  )
  const kinds = useMemo<readonly TargetKind[]>(() => kindsQuery.data ?? [], [kindsQuery.data])

  const deviceNames = useMemo<ReadonlyMap<number, string>>(
    () =>
      new Map([
        ...(catalogue.data ?? []).map((d): readonly [number, string] => [d.id, d.name]),
        ...(cameras.data ?? []).map((c): readonly [number, string] => [c.id, c.name]),
      ]),
    [catalogue.data, cameras.data],
  )

  const body = (() => {
    if (feed.entries.length === 0) {
      if (feed.error !== null) {
        return <ErrorState fill={false} title={t('v2.nc.history.error')} onRetry={feed.refetch} retryTestID="nc-history-retry" />
      }
      if (feed.isLoading) return <Loading />
      return <EmptyState fill={false} icon={History} title={t('v2.nc.history.empty')} testID="nc-history-empty" />
    }
    return (
      <View style={{ gap: SPACING.md }}>
        {feed.entries.map((entry) => (
          <HistoryRow key={entry.id} entry={entry} deviceNames={deviceNames} nowMs={nowMs} target={targetById.get(entry.targetId)} kinds={kinds} />
        ))}
        {feed.hasNextPage ? (
          <Button
            kind="secondary"
            label={t('v2.nc.history.loadMore')}
            busy={feed.isFetchingNextPage}
            onPress={feed.fetchNextPage}
            testID="nc-history-more"
          />
        ) : null}
        {feed.error !== null ? (
          <ErrorState fill={false} title={t('v2.nc.history.error')} onRetry={feed.refetch} />
        ) : null}
      </View>
    )
  })()

  return (
    <View testID="nc-history" style={{ gap: SPACING.xl }}>
      {isAdmin ? (
        <SegmentedControl<Scope>
          options={[
            { value: 'mine', label: t('v2.nc.history.scopeMine') },
            { value: 'everyone', label: t('v2.nc.history.scopeEveryone') },
          ]}
          value={scope}
          onChange={setScope}
        />
      ) : null}
      {body}
    </View>
  )
}

interface HistoryRowProps {
  readonly entry: NcHistoryEntry
  readonly deviceNames: ReadonlyMap<number, string>
  readonly nowMs: number
  readonly target: Target | undefined
  readonly kinds: readonly TargetKind[]
}

function HistoryRow({ entry, deviceNames, nowMs, target, kinds }: HistoryRowProps) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const device = isStateSummaryHistoryRow(entry)
    ? t('v2.nc.rules.history.stateSummary')
    : (deviceNames.get(entry.deviceId) ?? t('v2.nc.rules.history.deviceById', { id: entry.deviceId }))
  const body = historyRowBody(entry)
  const artifactId = entry.artifactIds?.[0]
  return (
    <View
      testID={`nc-history-row-${entry.id}`}
      style={{
        flexDirection: 'row',
        gap: SPACING.md,
        padding: SPACING.lg,
        borderRadius: RADIUS.lg,
        borderWidth: 1,
        borderColor: colors.borderSubtle,
        backgroundColor: colors.surface,
      }}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: colors.foreground, fontSize: 14, fontWeight: '600' }} numberOfLines={2}>
          {historyRowTitle(entry)}
        </Text>
        {body !== undefined ? (
          <Text style={{ color: colors.foregroundMuted, fontSize: 12 }} numberOfLines={2}>
            {body}
          </Text>
        ) : null}
        <Text style={{ color: colors.foregroundSubtle, fontSize: 12 }} numberOfLines={1}>
          {`${device} · ${capturedStamp(entry.createdAt)} · ${capturedLabel(entry.createdAt, nowMs, t)}`}
        </Text>
        <Text style={{ color: deliveryStatusColor(entry.status, colors), fontSize: 12, fontWeight: '600' }}>
          {t(deliveryStatusKey(entry.status))}
        </Text>
        {entry.error !== undefined && entry.error.length > 0 ? (
          <Text style={{ color: colors.danger, fontSize: 11, lineHeight: 15 }}>{entry.error}</Text>
        ) : null}
      </View>
      <HistoryPreview artifactId={artifactId} target={target} kinds={kinds} />
    </View>
  )
}

function Loading() {
  const { colors } = useTheme()
  return (
    <View testID="nc-history-loading" style={{ paddingVertical: SPACING['3xl'], alignItems: 'center' }}>
      <ActivityIndicator size="small" color={colors.foregroundSubtle} />
    </View>
  )
}
