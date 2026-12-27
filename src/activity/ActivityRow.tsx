/**
 * ActivityRow — one item of the Activity list: what it is, where it stands, and
 * (once it is a file) the two things you do with it.
 */
import React, { memo, useCallback, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { Translate } from '../data/export-format.js'

import { Badge } from '../components/ui/Badge.js'
import { ProgressStrip } from '../components/ui/ProgressStrip.js'
import { useDateLocale } from '../lib/date-locale.js'
import {
  Activity,
  Camera,
  Clapperboard,
  Download,
  ExternalLink,
  RefreshCw,
  Share2,
  Sparkles,
  Trash2,
  UserCheck,
  X,
  type LucideIcon,
} from '../lib/icons.js'
import { progressFrom } from '../lib/progress.js'
import { useTheme } from '../theme/theme-provider.js'
import { dangerInk, RADIUS, SPACING, TABULAR } from '../theme/tokens.js'
import type { AppUpdateActivityItem, JobKind, ReadyUpdate } from './activity-model.js'
import { hubJobClear, type DisplayItem, type HubJobItem } from './hub-jobs-model.js'
import {
  canCollect,
  canOpenResult,
  exportDurationLabel,
  jobCountLabel,
  appUpdateFailureReason,
  jobFailureReason,
  progressPercent,
  rowState,
  rowTitle,
  whenLabel,
} from './activity-present.js'

export interface ActivityRowProps {
  readonly item: DisplayItem
  readonly nowMs: number
  readonly onDownload: (item: DisplayItem) => Promise<void>
  readonly onShare: (item: DisplayItem) => Promise<void>
  readonly onRemove: (id: string) => void
  /** "Restart now" on a ready app update. */
  readonly onRestart: () => Promise<void>
  /** "Open result" on a finished hub job that is not an export. */
  readonly onOpenResult: (item: HubJobItem) => Promise<void>
}

const JOB_ICON: Readonly<Record<JobKind, LucideIcon>> = {
  'face-rescore': RefreshCw,
  'face-assign': UserCheck,
  'face-apply-suggestions': Sparkles,
  'face-analyze-assign': Sparkles,
  'face-delete': Trash2,
  'plate-assign': UserCheck,
  'plate-apply-suggestions': Sparkles,
  'plate-delete': Trash2,
}

function iconFor(item: DisplayItem): LucideIcon {
  if (item.kind === 'hub-job') return Activity
  if (item.kind === 'job') return JOB_ICON[item.jobKind]
  if (item.kind === 'app-update') return Download
  return item.kind === 'snapshot' ? Camera : Clapperboard
}

const ICON_BOX = 36
const ACTION_ICON = 16
const STRIP_HEIGHT = 4

export const ActivityRow = memo(function ActivityRow({
  item,
  nowMs,
  onDownload,
  onShare,
  onRemove,
  onRestart,
  onOpenResult,
}: ActivityRowProps): React.JSX.Element {
  const { t, i18n } = useTranslation()
  const { colors, mode } = useTheme()
  const locale = useDateLocale()
  const [busy, setBusy] = useState<'download' | 'share' | 'restart' | 'open' | null>(null)
  const [stripWidth, setStripWidth] = useState(0)

  const state = rowState(item)
  const running = state === 'queued' || state === 'rendering' || state === 'running'
  const percent = progressPercent(item)
  const KindIcon = iconFor(item)
  const duration = exportDurationLabel(item)
  const title =
    item.kind === 'app-update'
      ? updateTitle(item, t)
      : item.kind === 'hub-job'
        ? hubTitle(item, t, i18n.exists.bind(i18n))
        : rowTitle(item)
  const updateNames = item.kind === 'app-update' && item.updates.length > 1 ? item.updates.map((u) => updateName(u, t)).join(', ') : null
  const updateFailure = appUpdateFailureReason(item)
  const jobFailure = jobFailureReason(item)
  // A running job cannot be cleared; a queued one is cancelled by the same X.
  const removable = item.kind === 'hub-job' ? hubJobClear(item) !== null : state !== 'running'

  const stateColor =
    state === 'failed'
      ? colors.danger
      : state === 'ready' || state === 'done'
        ? colors.success
        : colors.foregroundMuted
  const stateText = stateLabel(item, state, percent, t)

  const run = useCallback(
    async (kind: 'download' | 'share' | 'restart' | 'open'): Promise<void> => {
      setBusy(kind)
      try {
        if (kind === 'restart') await onRestart()
        else if (kind === 'open') {
          if (item.kind === 'hub-job') await onOpenResult(item)
        }
        else await (kind === 'download' ? onDownload(item) : onShare(item))
      } finally {
        setBusy(null)
      }
    },
    [item, onDownload, onShare, onRestart, onOpenResult],
  )

  const onStripLayout = useCallback((e: LayoutChangeEvent): void => {
    setStripWidth(e.nativeEvent.layout.width)
  }, [])

  return (
    <View
      style={[styles.row, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
      accessibilityLabel={`${title}, ${stateText}`}
    >
      <View style={styles.head}>
        <View style={[styles.iconBox, { backgroundColor: colors.surfaceHover }]}>
          <KindIcon size={18} color={colors.foregroundMuted} />
        </View>
        <View style={styles.titles}>
          <View style={styles.titleLine}>
            <Text style={[styles.title, styles.titleText, { color: colors.foreground }]} numberOfLines={1}>
              {title}
            </Text>
            {item.kind === 'hub-job' ? (
              <Badge label={t('v2.activity.hubChip')} tone="neutral" look="outline" size="sm" />
            ) : null}
          </View>
          <Text style={[styles.sub, TABULAR, { color: colors.foregroundMuted }]} numberOfLines={1}>
            {whenLabel(item, nowMs, locale)}
            {duration !== null ? ` · ${duration}` : ''}
          </Text>
          {updateNames === null ? null : (
            <Text testID="activity-update-names" style={[styles.sub, { color: colors.foregroundMuted }]} numberOfLines={3}>
              {updateNames}
            </Text>
          )}
          {/* Its own line: beside the time it squeezed the duration to "1:…". */}
          <Text style={[styles.state, { color: stateColor }]} numberOfLines={item.kind === 'job' || item.kind === 'hub-job' ? 2 : 1}>
            {stateText}
          </Text>
        </View>
        {removable ? (
          <Pressable
            onPress={() => onRemove(item.id)}
            hitSlop={8}
            style={styles.remove}
            accessibilityRole="button"
            accessibilityLabel={removeLabel(item, state, t)}
          >
            <X size={ACTION_ICON} color={colors.foregroundSubtle} />
          </Pressable>
        ) : null}
      </View>

      {running ? (
        <View onLayout={onStripLayout} style={styles.strip}>
          <ProgressStrip
            progress={progressFrom(percent === null ? null : percent / 100)}
            width={stripWidth}
            color={colors.primary}
            trackColor={colors.border}
            height={STRIP_HEIGHT}
          />
        </View>
      ) : null}

      {state === 'failed' && item.kind === 'export' && item.error !== null ? (
        <Text style={[styles.reason, { color: dangerInk(mode) }]} numberOfLines={2}>
          {item.error}
        </Text>
      ) : null}
      {jobFailure !== null ? (
        <Text style={[styles.reason, { color: dangerInk(mode) }]} numberOfLines={2}>
          {jobFailure}
        </Text>
      ) : null}

      {updateFailure !== null ? (
        <Text style={[styles.reason, { color: dangerInk(mode) }]} numberOfLines={2}>
          {updateFailure}
        </Text>
      ) : null}

      {item.kind === 'app-update' && item.state === 'ready' ? (
        <View style={styles.actions}>
          <ActionButton
            label={t('v2.updates.install')}
            busy={busy === 'restart'}
            disabled={busy !== null}
            onPress={() => void run('restart')}
            icon={<RefreshCw size={ACTION_ICON} color={colors.primaryForeground} />}
            filled
          />
        </View>
      ) : null}

      {canOpenResult(item) ? (
        <View style={styles.actions}>
          <ActionButton
            label={t('v2.activity.openResult')}
            busy={busy === 'open'}
            disabled={busy !== null}
            onPress={() => void run('open')}
            icon={<ExternalLink size={ACTION_ICON} color={colors.primaryForeground} />}
            filled
          />
        </View>
      ) : null}

      {canCollect(item) ? (
        <View style={styles.actions}>
          <ActionButton
            label={t('v2.activity.download')}
            busy={busy === 'download'}
            disabled={busy !== null}
            onPress={() => void run('download')}
            icon={<Download size={ACTION_ICON} color={colors.primaryForeground} />}
            filled
          />
          <ActionButton
            label={t('v2.activity.share')}
            busy={busy === 'share'}
            disabled={busy !== null}
            onPress={() => void run('share')}
            icon={<Share2 size={ACTION_ICON} color={colors.foreground} />}
          />
        </View>
      ) : null}
    </View>
  )
})

/** One thing that is ready, by name and version: an app of the hub, or the app itself. */
function updateName({ label, version, beta }: ReadyUpdate, t: Translate): string {
  const name = label === null ? t('v2.activity.appUpdate.itself') : t(label.key, { defaultValue: label.fallback })
  const named = version === null || version === '' ? name : `${name} ${version}`
  return beta === true ? t('v2.activity.appUpdate.beta', { name: named }) : named
}

/** The heading: what is ready, by name when it is one thing; the app itself while its own update is on its way. */
function updateTitle(item: AppUpdateActivityItem, t: Translate): string {
  const [first, ...more] = item.updates
  if (first === undefined) return t('v2.activity.appUpdate.itself')
  return more.length > 0 ? t('v2.activity.appUpdate.several', { count: item.updates.length }) : t('v2.activity.appUpdate.one', { name: updateName(first, t) })
}

function removeLabel(item: DisplayItem, state: ReturnType<typeof rowState>, t: Translate): string {
  if (item.kind === 'hub-job') return hubJobClear(item) === 'cancel' ? t('v2.activity.cancel') : t('v2.activity.remove')
  if (item.kind === 'app-update') return t('v2.updates.later')
  return state === 'queued' && item.kind === 'job' ? t('v2.activity.cancel') : t('v2.activity.remove')
}

/** The state line: a job says how far it is or what it did; a file says where it stands. */
function stateLabel(
  item: DisplayItem,
  state: ReturnType<typeof rowState>,
  percent: number | null,
  t: Translate,
): string {
  if (item.kind === 'hub-job' && item.state === 'running') {
    const count = jobCountLabel(item)
    return count === null ? t('v2.activity.state.running') : t('v2.activity.state.runningCount', { count })
  }
  if (item.kind === 'job') {
    if (item.state === 'running') {
      const count = jobCountLabel(item)
      return count === null ? t('v2.activity.state.running') : t('v2.activity.state.runningCount', { count })
    }
    if (item.state === 'done' && item.summary !== null) return item.summary
    if (item.state === 'failed' && item.interrupted) return t('v2.activity.state.interrupted')
  }
  if (item.kind === 'app-update') {
    if (item.state === 'checking') return t('v2.activity.appUpdate.checking')
    if (item.state === 'downloading') {
      return percent === null
        ? t('v2.activity.appUpdate.downloading')
        : t('v2.activity.appUpdate.downloadingPct', { pct: percent })
    }
    return t(item.state === 'ready' ? 'v2.activity.appUpdate.ready' : 'v2.activity.appUpdate.failed')
  }
  if (state === 'rendering' && percent !== null) return t('v2.activity.state.renderingPct', { pct: percent })
  return t(`v2.activity.state.${state}`)
}

interface ActionButtonProps {
  readonly label: string
  readonly icon: React.ReactNode
  readonly onPress: () => void
  readonly busy: boolean
  readonly disabled: boolean
  readonly filled?: boolean
}

function ActionButton({ label, icon, onPress, busy, disabled, filled = false }: ActionButtonProps): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, busy }}
      style={[
        styles.action,
        filled
          ? { backgroundColor: colors.primary, borderColor: colors.primary }
          : { backgroundColor: colors.surfaceHover, borderColor: colors.border },
        disabled && !busy ? styles.dim : null,
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={filled ? colors.primaryForeground : colors.foreground} /> : icon}
      <Text style={[styles.actionText, { color: filled ? colors.primaryForeground : colors.foreground }]}>
        {label}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: {
    borderWidth: 1,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: SPACING.lg },
  iconBox: {
    width: ICON_BOX,
    height: ICON_BOX,
    borderRadius: RADIUS.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titles: { flex: 1, minWidth: 0, gap: 2 },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  titleText: { flexShrink: 1 },
  title: { fontSize: 15, fontWeight: '600' },
  sub: { fontSize: 12 },
  state: { fontSize: 12, fontWeight: '600' },
  remove: { padding: SPACING.xs },
  strip: { width: '100%' },
  reason: { fontSize: 12 },
  actions: { flexDirection: 'row', gap: SPACING.md },
  action: {
    flex: 1,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.md,
    borderWidth: 1,
    borderRadius: RADIUS.lg,
    paddingHorizontal: SPACING.lg,
  },
  actionText: { fontSize: 13, fontWeight: '600' },
  dim: { opacity: 0.5 },
})

/** The producer's own title when this catalogue knows its key, else the job kind's label, else the raw kind. */
function hubTitle(item: HubJobItem, t: Translate, exists: (key: string) => boolean): string {
  if (item.titleKey !== '' && exists(item.titleKey)) return t(item.titleKey, item.titleParams)
  return t(`v2.activity.hubKind.${item.jobKind.replaceAll('.', '_')}`, { defaultValue: item.jobKind })
}
