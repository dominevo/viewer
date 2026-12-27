/**
 * ActivitySection — the Activity centre inside the phone's shell sheet: the same rows and
 * actions as the rail's popover (`useActivityList` + `ActivityRow`: restart for an update,
 * download, share, open result, remove, clear finished), at the top of the sheet. Not drawn
 * while the centre has nothing to show (a hub that failed to answer is still said). It is mounted only while the sheet is open, so
 * opening the sheet marks everything seen.
 */
import React from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { useAppStore } from '../apps/app-store.js'
import { useViewportSize } from '../hooks/use-viewport-size.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { ActivityRow } from './ActivityRow.js'
import { useRestartForUpdate } from './use-restart-for-update.js'
import { useActivityList } from './use-activity-list.js'

export const ACTIVITY_SECTION_TEST_ID = 'shell-sheet-activity'

/** The list scrolls inside past this share of the window, so the apps and rows below stay in reach. */
const MAX_HEIGHT_SHARE = 0.32

export function ActivitySection(): React.JSX.Element | null {
  const { t } = useTranslation()
  const restart = useRestartForUpdate()
  const { colors } = useTheme()
  const { height } = useViewportSize()
  const closeShellSheet = useAppStore((s) => s.closeShellSheet)
  const { listed, listFailed, canClearFinished, nowMs, clearFinished, clearItem, onDownload, onShare, onOpenResult } =
    useActivityList(true, closeShellSheet)
  // Nothing listed and the hub answered: nothing to show. A hub that did not answer is said, not hidden.
  if (listed.length === 0 && !listFailed) return null
  return (
    <View testID={ACTIVITY_SECTION_TEST_ID} style={[styles.block, { borderBottomColor: colors.borderSubtle }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.foregroundSubtle }]}>{t('v2.activity.title')}</Text>
        {canClearFinished ? (
          <Pressable onPress={clearFinished} hitSlop={8} accessibilityRole="button">
            <Text style={[styles.clear, { color: colors.primary }]}>{t('v2.activity.clearFinished')}</Text>
          </Pressable>
        ) : null}
      </View>
      <ScrollView style={{ maxHeight: height * MAX_HEIGHT_SHARE }} contentContainerStyle={styles.list} nestedScrollEnabled>
        {listFailed ? (
          <Text style={[styles.note, { color: colors.foregroundMuted }]}>{t('v2.activity.hubUnknown')}</Text>
        ) : null}
        {listed.map((item) => (
          <ActivityRow
            key={item.id}
            item={item}
            nowMs={nowMs}
            onDownload={onDownload}
            onShare={onShare}
            onRemove={clearItem}
            onRestart={restart}
            onOpenResult={onOpenResult}
          />
        ))}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  block: { borderBottomWidth: StyleSheet.hairlineWidth, marginBottom: SPACING.sm, paddingBottom: SPACING.sm },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.sm,
  },
  title: { fontSize: TYPOGRAPHY.size.xs, fontWeight: TYPOGRAPHY.weight.medium },
  clear: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
  list: { paddingHorizontal: SPACING.lg, gap: SPACING.md },
  note: { fontSize: TYPOGRAPHY.size.sm, paddingHorizontal: SPACING.xs },
})
