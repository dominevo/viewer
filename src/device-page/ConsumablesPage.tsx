/** A device's consumables: what is left of each, what needs a person, and "mark as replaced" for who may say it. */
import React, { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { HeroModel } from '@dominevo/types'

import { Button } from '../components/ui/Button.js'
import { useConfirm } from '../components/ui/confirm.js'
import { useIsAdmin } from '../data/use-me.js'
import type { Translate } from '../data/export-format.js'
import { commandErrorText } from '../lib/command-error-text.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING, TABULAR, TYPOGRAPHY } from '../theme/tokens.js'
import { sinceText, useClock } from './age.js'
import { PageCard } from './PageCard.js'
import { PageScroll } from './PageScroll.js'
import { useConsumableDetails, useConsumableReset, type ConsumableDetail } from './use-consumables.js'

const BAR = 6
const HOUR_S = 3600
const DAYS_FROM_HOURS = 48

/** The life left as the device counts it; `null` = it does not say. */
export function remainingText(remaining: ConsumableDetail['remaining'], t: Translate): string | null {
  if (remaining === null || remaining.value === null) return null
  const { kind, value } = remaining
  if (kind === 'count') return t('v2.devicePage.consumable.leftCount', { count: Math.round(value) })
  if (kind === 'distance') return t('v2.devicePage.consumable.leftKm', { km: Math.round(value / 100) / 10 })
  const hours = Math.round(value / HOUR_S)
  return hours < DAYS_FROM_HOURS
    ? t('v2.devicePage.consumable.leftHours', { count: hours })
    : t('v2.devicePage.consumable.leftDays', { count: Math.round(hours / 24) })
}

/** The notes on one line, starting with a capital whichever comes first. */
function sentence(notes: readonly string[]): string {
  const line = notes.join(' · ')
  return line.charAt(0).toUpperCase() + line.slice(1)
}

export function ConsumablesPage({ deviceId, consumables }: {
  readonly deviceId: number
  readonly consumables: NonNullable<HeroModel['consumables']>
}): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const confirm = useConfirm()
  const now = useClock()
  const isAdmin = useIsAdmin()
  const read = useConsumableDetails(deviceId)
  const details = read.data ?? []
  // `null` is a read that failed: what is missing below is not known, and it says so.
  const unread = read.data === null || read.isError
  const reset = useConsumableReset(deviceId)
  const [failed, setFailed] = useState<{ readonly key: string; readonly text: string } | null>(null)
  const translate: Translate = (key, opts) => t(key, opts)

  const replace = async (key: string, name: string): Promise<void> => {
    const sure = await confirm({ title: t('v2.devicePage.consumable.replaceTitle', { name }), message: t('v2.devicePage.consumable.replaceMessage'), confirmLabel: t('v2.devicePage.consumable.replace') })
    if (!sure) return
    setFailed(null)
    reset.mutate(key, { onError: (error) => setFailed({ key, text: commandErrorText(t, error, t('v2.devicePage.consumable.replaceFailed')) }) })
  }

  return (
    <PageScroll testID="device-consumables-page">
      {unread ? (
        <View style={styles.unread}>
          <Text accessibilityRole="alert" style={[styles.note, styles.name, { color: colors.danger }]}>
            {t('v2.devicePage.consumable.unreadable')}
          </Text>
          <Button kind="neutral" label={t('common.retry')} busy={read.isFetching} onPress={() => void read.refetch()} testID="device-consumables-retry" />
        </View>
      ) : null}
      <PageCard>
        {consumables.items.map((item, index) => {
          const detail = details.find((d) => d.key === item.key) ?? null
          const word = detail?.status == null || detail.status === 'ok' ? (item.needsAttention ? 'attention' : null) : detail.status
          const notes = [
            word === null ? null : t(`v2.devicePage.consumable.status.${word}`),
            remainingText(detail?.remaining ?? null, translate),
            detail?.lastResetAt == null ? null : t('v2.devicePage.consumable.replaced', { when: sinceText({ at: detail.lastResetAt, kind: 'updated' }, now, translate) }),
          ].filter((note): note is string => note !== null)
          return (
            <View key={item.key} style={[styles.item, index === 0 ? null : [styles.next, { borderTopColor: colors.border }]]} testID={`device-consumable-${item.key}`}>
              <View style={styles.line}>
                <Text style={[styles.name, { color: colors.foreground }]}>{item.label}</Text>
                <Text style={[styles.level, TABULAR, { color: colors.foreground }]}>{item.level === null ? '—' : `${Math.round(item.level)}%`}</Text>
              </View>
              {item.level === null ? null : (
                <View style={[styles.track, { backgroundColor: colors.surfaceHover }]}>
                  <View style={[styles.fill, { width: `${Math.min(100, Math.max(0, item.level))}%`, backgroundColor: item.needsAttention ? colors.warningFill : colors.successFill }]} />
                </View>
              )}
              {notes.length === 0 ? null : <Text style={[styles.note, { color: colors.foregroundMuted }]}>{sentence(notes)}</Text>}
              {isAdmin && detail?.resettable === true ? (
                <Button kind="neutral" label={t('v2.devicePage.consumable.replace')} disabled={reset.isPending && reset.variables !== item.key} busy={reset.isPending && reset.variables === item.key} onPress={() => void replace(item.key, item.label)} testID={`device-consumable-reset-${item.key}`} />
              ) : null}
              {failed?.key === item.key ? <Text accessibilityRole="alert" style={[styles.note, { color: colors.danger }]}>{failed.text}</Text> : null}
            </View>
          )
        })}
      </PageCard>
    </PageScroll>
  )
}

const styles = StyleSheet.create({
  unread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.lg },
  item: { gap: SPACING.lg },
  next: { borderTopWidth: 1, paddingTop: SPACING.xl },
  line: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: SPACING.xl },
  name: { flex: 1, fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.regular },
  level: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.bold },
  track: { height: BAR, borderRadius: RADIUS.pill, overflow: 'hidden' },
  fill: { height: BAR, borderRadius: RADIUS.pill },
  note: { fontSize: TYPOGRAPHY.size.sm },
})
