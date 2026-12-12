/**
 * LogView — a virtualised monospace log: a level filter (this level and worse), an optional text
 * filter, and a follow-the-tail toggle. Lines are given oldest first; the tail is the end. Scrolling
 * away from the end stops following; reaching it again resumes. Promoted from the scraper's local
 * logs screen. Loading / failed / empty are the caller's (`EmptyState`, `SkeletonBox`): pass them as `empty`.
 */
import React, { useMemo, useRef, useState } from 'react'
import { FlatList, Pressable, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { useTranslation } from 'react-i18next'
import { ArrowDown } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TABULAR, TYPOGRAPHY, type ColorTokens } from '../../theme/tokens.js'
import { mono } from './mono-font.js'
import { SegmentedTabs } from './SegmentedTabs.js'
import { distanceFromEnd, filterLogLines, LOG_LEVELS, nextFollow, shortTime, type LogLevel, type LogViewLine } from './log-view-model.js'

export interface LogViewProps {
  readonly lines: readonly LogViewLine[]
  /** Controlled threshold; omit for the view to keep its own (default `info`). */
  readonly level?: LogLevel
  readonly onLevelChange?: (level: LogLevel) => void
  readonly query?: string
  /** Follow the tail on mount. Default on. */
  readonly initialFollow?: boolean
  /** Shown when no line passes the filters. */
  readonly empty?: React.ReactNode
  readonly testID?: string
}

function levelColor(colors: ColorTokens, level: LogLevel): string {
  return level === 'error' ? colors.danger : level === 'warn' ? colors.warning : level === 'info' ? colors.foregroundMuted : colors.foregroundSubtle
}

export function LogView({ lines, level, onLevelChange, query = '', initialFollow = true, empty, testID }: LogViewProps): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const [ownLevel, setOwnLevel] = useState<LogLevel>('info')
  const [following, setFollowing] = useState(initialFollow)
  const list = useRef<FlatList<LogViewLine>>(null)
  const minLevel = level ?? ownLevel
  const shown = useMemo(() => filterLogLines(lines, minLevel, query), [lines, minLevel, query])
  const tabs = LOG_LEVELS.map((l) => ({ id: l, label: t(`v2.kit.logs.level.${l}`, { defaultValue: l }) }))

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>): void => {
    const { contentSize, layoutMeasurement, contentOffset } = e.nativeEvent
    setFollowing((f) => nextFollow(f, { type: 'scroll', distanceFromEnd: distanceFromEnd(contentSize.height, layoutMeasurement.height, contentOffset.y) }))
  }
  const toggle = (): void => {
    const next = nextFollow(following, { type: 'toggle' })
    setFollowing(next)
    if (next) list.current?.scrollToEnd({ animated: true })
  }

  return (
    <View style={styles.page} testID={testID}>
      <View style={styles.bar}>
        <View style={styles.levels}>
          <SegmentedTabs
            options={tabs}
            value={minLevel}
            onChange={(l) => {
              setOwnLevel(l)
              onLevelChange?.(l)
            }}
          />
        </View>
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel={t('v2.kit.logs.follow', { defaultValue: 'Follow' })}
          accessibilityState={{ checked: following }}
          onPress={toggle}
          style={[styles.follow, { backgroundColor: following ? colors.primary : colors.surface, borderColor: colors.border }]}
        >
          <ArrowDown size={14} color={following ? colors.primaryForeground : colors.foregroundMuted} />
          <Text style={[styles.followText, { color: following ? colors.primaryForeground : colors.foregroundMuted }]}>
            {t('v2.kit.logs.follow', { defaultValue: 'Follow' })}
          </Text>
        </Pressable>
      </View>
      <FlatList
        ref={list}
        data={shown}
        keyExtractor={(line) => line.id}
        ListEmptyComponent={empty === undefined ? undefined : <>{empty}</>}
        onScroll={onScroll}
        scrollEventThrottle={64}
        onContentSizeChange={() => {
          if (following) list.current?.scrollToEnd({ animated: false })
        }}
        initialNumToRender={30}
        windowSize={9}
        removeClippedSubviews
        renderItem={({ item }) => (
          <View accessible accessibilityLabel={`${item.level} ${shortTime(item.time)} ${item.message}`} style={[styles.line, { borderBottomColor: colors.borderSubtle }]}>
            <Text style={[styles.meta, mono(), TABULAR, { color: levelColor(colors, item.level) }]} numberOfLines={1}>
              {`${shortTime(item.time)} ${item.level.toUpperCase()}${item.scope !== undefined && item.scope !== '' ? ` ${item.scope}` : ''}`}
            </Text>
            <Text selectable style={[styles.message, mono(), { color: colors.foreground }]}>{item.message}</Text>
          </View>
        )}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: SPACING.lg },
  bar: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  levels: { flex: 1, minWidth: 0 },
  follow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.lg, borderRadius: RADIUS.lg, borderWidth: StyleSheet.hairlineWidth },
  followText: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.bold },
  line: { paddingVertical: SPACING.md, gap: SPACING.xs, borderBottomWidth: StyleSheet.hairlineWidth },
  meta: { fontSize: TYPOGRAPHY.size.xs },
  message: { fontSize: TYPOGRAPHY.size.sm },
})
