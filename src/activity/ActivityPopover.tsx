/**
 * ActivityPopover — the Activity list: what this device queued or captured and
 * what the hub runs for this user, newest first, as a popover anchored to the
 * Activity button on the shell rail (the same `AnchoredMenu` the account menu
 * uses), as tall as its rows up to about half the window, then scrolling inside.
 * The rows and their actions are `useActivityList` + `ActivityRow`, the same the
 * shell sheet's Activity section shows on a phone.
 *
 * Opening it marks everything seen (the "ready" dot clears) and keeps doing so
 * while it stays open.
 */
import React, { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { AnchoredMenu } from '../components/ui/AnchoredMenu.js'
import type { AnchorRect } from '../components/ui/dropdown-placement.js'
import { useViewportSize } from '../hooks/use-viewport-size.js'
import { Activity, X } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { accentInk, SPACING } from '../theme/tokens.js'
import { POPOVER_MIN_WIDTH } from '../navigation/popover-metrics.js'
import { activityPopoverSize } from './activity-popover-size.js'
import { ActivityRow } from './ActivityRow.js'
import { useRestartForUpdate } from './use-restart-for-update.js'
import { useActivityList } from './use-activity-list.js'

export interface ActivityPopoverProps {
  readonly visible: boolean
  readonly onClose: () => void
  readonly anchor: AnchorRect | null
  readonly menuAlign: 'start' | 'end'
}

export function ActivityPopover({ visible, onClose, anchor, menuAlign }: ActivityPopoverProps): React.JSX.Element {
  const { t } = useTranslation()
  const restart = useRestartForUpdate()
  const { colors, mode } = useTheme()
  const { listed, listFailed, canClearFinished, nowMs, clearFinished, clearItem, onDownload, onShare, onOpenResult } =
    useActivityList(visible, onClose)

  const { height } = useViewportSize()
  // As tall as its rows, up to about half the window; the list scrolls inside
  // past that. `AnchoredMenu` places the card from its estimated height, so the
  // estimate follows the list's measured content once it has been laid out.
  const [measuredBody, setMeasuredBody] = useState<number | null>(null)
  const { sheetHeight, maxBodyHeight } = activityPopoverSize(listed.length, measuredBody, height)

  return (
    <AnchoredMenu
      visible={visible}
      onRequestClose={onClose}
      anchor={anchor}
      align={menuAlign}
      preferredPlacement={anchor !== null && anchor.y > height / 2 ? 'above' : 'below'}
      minWidth={POPOVER_MIN_WIDTH}
      estimatedHeight={sheetHeight}
    >
      <View style={styles.header}>
        <Text style={[styles.heading, { color: colors.foreground }]}>{t('v2.activity.title')}</Text>
        <View style={styles.headerActions}>
          {canClearFinished ? (
            <Pressable onPress={clearFinished} hitSlop={8} accessibilityRole="button">
              <Text style={[styles.clear, { color: accentInk(mode) }]}>{t('v2.activity.clearFinished')}</Text>
            </Pressable>
          ) : null}
          <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('v2.common.close')}>
            <X size={18} color={colors.foregroundMuted} />
          </Pressable>
        </View>
      </View>
      {listed.length === 0 && listFailed ? (
        // The hub did not answer: say so. "Nothing here yet" would claim the hub has no jobs.
        <View style={styles.empty}>
          <Activity size={22} color={colors.foregroundSubtle} />
          <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{t('v2.activity.hubUnknown')}</Text>
        </View>
      ) : listed.length === 0 ? (
        <View style={styles.empty}>
          <Activity size={22} color={colors.foregroundSubtle} />
          <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{t('v2.activity.empty')}</Text>
          <Text style={[styles.emptyHint, { color: colors.foregroundMuted }]}>{t('v2.activity.emptyHint')}</Text>
        </View>
      ) : (
        <ScrollView
          style={{ maxHeight: maxBodyHeight }}
          contentContainerStyle={styles.list}
          onContentSizeChange={(_w, h) => setMeasuredBody(h)}
          nestedScrollEnabled
        >
          {listFailed ? (
            <Text style={[styles.hubNote, { color: colors.foregroundMuted }]}>{t('v2.activity.hubUnknown')}</Text>
          ) : null}
          {listed.map((item) => (
            <ActivityRow key={item.id} item={item} nowMs={nowMs} onDownload={onDownload} onShare={onShare} onRemove={clearItem} onRestart={restart} onOpenResult={onOpenResult} />
          ))}
        </ScrollView>
      )}
    </AnchoredMenu>
  )
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.lg,
  },
  heading: { fontSize: 16, fontWeight: '700' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: SPACING.lg },
  clear: { fontSize: 13, fontWeight: '600' },
  list: { paddingHorizontal: SPACING.sm, paddingBottom: SPACING.sm, gap: SPACING.md },
  empty: { alignItems: 'center', justifyContent: 'center', gap: SPACING.md, paddingHorizontal: SPACING['2xl'], paddingVertical: SPACING['2xl'] },
  emptyTitle: { fontSize: 15, fontWeight: '600' },
  hubNote: { fontSize: 12, paddingHorizontal: SPACING.xs },
  emptyHint: { fontSize: 13, textAlign: 'center' },
})
