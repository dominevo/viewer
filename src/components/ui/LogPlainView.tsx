/**
 * LogPlainView — `LogView` with `mode: 'plain'` (planning#1577): a text file or a raw log, as it is. A search that marks
 * its results and steps through them, an optional follow of the end, and earlier lines when the person reaches the top.
 *
 * Built for long files: the rows are recycled and measured as they come (`FlashList`), a very long line is drawn in
 * pieces, and the search waits for the typing. The text itself is the caller's, from `plainLogLines`, `appendLogText` and
 * `prependLogText`, whose line ids hold the reader's place when text arrives on either side.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { useTranslation } from 'react-i18next'
import { FlashList, type FlashListRef, type ListRenderItem } from '@shopify/flash-list'
import { ChevronDown, ChevronUp, Info, Lock, type LucideIcon } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { accentInk, RADIUS, SPACING, TABULAR, TYPOGRAPHY } from '../../theme/tokens.js'
import { LogFollowSwitch } from './LogFollowSwitch.js'
import { LogPlainRow } from './LogPlainRow.js'
import { distanceFromEnd } from './log-view-model.js'
import {
  earlierWanted,
  followAfterScroll,
  MAX_MATCHES,
  nearEnd,
  plainRows,
  rowMarks,
  rowOfMatch,
  type PlainLogLine,
  type PlainLogRow,
  type ScrollStep,
} from './log-plain-model.js'
import { SearchField } from './SearchField.js'
import { SheetIconButton } from './SheetHeader.js'
import { usePlainLogSearch, type PlainLogSearch } from './use-plain-log-search.js'

/** A line above the text that says something about the file. */
export interface LogViewNote {
  readonly icon: 'info' | 'lock'
  readonly text: string
}

export interface LogViewPlainProps {
  readonly mode: 'plain'
  readonly lines: readonly PlainLogLine[]
  /** Offer the follow of the end. Off for a file that does not grow. Default on. */
  readonly followable?: boolean
  /** Follow the end on mount. Default on. */
  readonly initialFollow?: boolean
  /** Open at the end of the text instead of its start, without following it. Default: only when it follows on mount. */
  readonly openAtEnd?: boolean
  /** Read the file again only while this says so. Also called when a search or a scroll up stops the follow. */
  readonly onFollowChange?: (following: boolean) => void
  /** Which part of the file is loaded ("Last 1 MB of 48 MB"), in the caller's words. */
  readonly partLabel?: string
  /** There are lines before the first one. They are asked for by the link, and when the person scrolls to the top. */
  readonly hasEarlier?: boolean
  readonly loadingEarlier?: boolean
  readonly onLoadEarlier?: () => void
  readonly note?: LogViewNote
  /** Shown when there is no text. */
  readonly empty?: React.ReactNode
  /** The search field is `<testID>-search`. */
  readonly testID?: string
}

interface VisibleRows {
  readonly viewableItems: readonly { readonly item: PlainLogRow }[]
}

const NOTE_ICONS: Readonly<Record<LogViewNote['icon'], LucideIcon>> = { info: Info, lock: Lock }

/** A result is brought this far down the view, with the lines before it still in sight. */
const RESULT_AT = 0.3

export function LogPlainView({
  lines,
  followable = true,
  initialFollow = true,
  openAtEnd = followable && initialFollow,
  onFollowChange,
  partLabel,
  hasEarlier = false,
  loadingEarlier = false,
  onLoadEarlier,
  note,
  empty,
  testID,
}: LogViewPlainProps): React.JSX.Element {
  const { colors, mode } = useTheme()
  const { t } = useTranslation()
  const list = useRef<FlashListRef<PlainLogRow>>(null)
  const [following, setFollowing] = useState(followable && initialFollow)
  const search = usePlainLogSearch(lines)
  const rows = useMemo(() => plainRows(lines), [lines])
  const marks = useMemo(() => rowMarks(rows, search.matches), [rows, search.matches])
  const topLine = useRef(lines[0]?.id ?? 0)
  const lastOffset = useRef(0)
  /** Opened at the end, and still there: the list scrolling itself to it is not the person reaching it. */
  const atOpeningEnd = useRef(openAtEnd)

  const follow = (next: boolean): void => {
    if (next === following) return
    setFollowing(next)
    onFollowChange?.(next)
  }

  const onVisible = useCallback(({ viewableItems }: VisibleRows): void => {
    const top = viewableItems[0]?.item
    if (top !== undefined) topLine.current = top.lineId
  }, [])

  const askEarlier = useAskEarlier({ firstLine: lines[0]?.id, hasEarlier, loadingEarlier, onLoadEarlier })

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>): void => {
    const { contentSize, layoutMeasurement, contentOffset } = e.nativeEvent
    const step: ScrollStep = {
      from: lastOffset.current,
      to: contentOffset.y,
      distanceFromEnd: distanceFromEnd(contentSize.height, layoutMeasurement.height, contentOffset.y),
    }
    lastOffset.current = contentOffset.y
    if (step.to < step.from && !nearEnd(step)) atOpeningEnd.current = false
    // A result on the last lines is not a wish to follow them.
    if (followable && (following || !(search.searching || atOpeningEnd.current))) follow(followAfterScroll(following, step))
    if (earlierWanted(step)) askEarlier('scroll')
  }

  const toggle = (): void => {
    if (!following) list.current?.scrollToEnd({ animated: false })
    follow(!following)
  }

  useShowMatch(list, rows, search)

  const { position } = search
  const renderItem = useCallback<ListRenderItem<PlainLogRow>>(
    ({ item }) => {
      const own = marks.get(item.key)
      return <LogPlainRow text={item.text} marks={own} current={own === undefined ? -1 : position} />
    },
    [marks, position],
  )

  const total = search.matches.length
  const partial = hasEarlier || partLabel !== undefined
  const count = { current: search.position + 1, total: total === MAX_MATCHES ? `${MAX_MATCHES}+` : String(total) }
  const NoteIcon = note === undefined ? null : NOTE_ICONS[note.icon]

  return (
    <View style={styles.page} testID={testID}>
      <View style={styles.bar}>
        <View style={styles.field}>
          <SearchField
            value={search.query}
            onChange={(query) => {
              if (query !== '') follow(false)
              search.search(query, topLine.current)
            }}
            onSubmit={() => search.step(1)}
            placeholder={t('v2.kit.logs.search', { defaultValue: 'Search the text' })}
            testID={testID === undefined ? undefined : `${testID}-search`}
          />
        </View>
        {followable ? <LogFollowSwitch compact following={following} onToggle={toggle} /> : null}
      </View>

      {search.searching ? (
        <View style={styles.info}>
          <Text accessibilityLiveRegion="polite" style={[styles.infoText, TABULAR, { color: colors.foregroundMuted }]} numberOfLines={2}>
            {total === 0
              ? partial
                ? t('v2.kit.logs.noMatchLoaded', { defaultValue: 'No results in the loaded part' })
                : t('v2.kit.logs.noMatch', { defaultValue: 'No results' })
              : partial
                ? t('v2.kit.logs.matchLoaded', { ...count, defaultValue: '{{current}} of {{total}} in the loaded part' })
                : t('v2.kit.logs.match', { ...count, defaultValue: '{{current}} of {{total}}' })}
          </Text>
          <SheetIconButton icon={ChevronUp} label={t('v2.kit.logs.previous', { defaultValue: 'Previous result' })} disabled={total === 0} onPress={() => search.step(-1)} />
          <SheetIconButton icon={ChevronDown} label={t('v2.kit.logs.next', { defaultValue: 'Next result' })} disabled={total === 0} onPress={() => search.step(1)} />
        </View>
      ) : partial ? (
        <View style={styles.info}>
          <Text style={[styles.infoText, { color: colors.foregroundMuted }]} numberOfLines={2}>
            {partLabel ?? ''}
          </Text>
          {hasEarlier && onLoadEarlier !== undefined ? (
            <Pressable accessibilityRole="button" accessibilityState={{ disabled: loadingEarlier, busy: loadingEarlier }} disabled={loadingEarlier} hitSlop={SPACING.lg} onPress={() => askEarlier('link')}>
              <Text style={[styles.link, { color: loadingEarlier ? colors.foregroundMuted : accentInk(mode) }]}>
                {loadingEarlier ? t('v2.kit.logs.loadingEarlier', { defaultValue: 'Loading earlier lines…' }) : t('v2.kit.logs.loadEarlier', { defaultValue: 'Load earlier lines' })}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {note !== undefined && NoteIcon !== null ? (
        <View style={styles.info}>
          <NoteIcon size={14} color={colors.foregroundMuted} />
          <Text style={[styles.infoText, { color: colors.foregroundMuted }]}>{note.text}</Text>
        </View>
      ) : null}

      <View style={[styles.box, { borderColor: colors.border }]}>
        <FlashList
          ref={list}
          data={rows}
          keyExtractor={rowKey}
          renderItem={renderItem}
          extraData={renderItem}
          ListEmptyComponent={empty === undefined ? undefined : <>{empty}</>}
          contentContainerStyle={styles.content}
          onScroll={onScroll}
          scrollEventThrottle={16}
          onViewableItemsChanged={onVisible}
          onContentSizeChange={() => {
            if (following) list.current?.scrollToEnd({ animated: false })
          }}
          maintainVisibleContentPosition={openAtEnd ? FROM_THE_END : undefined}
          testID={testID === undefined ? undefined : `${testID}-list`}
        />
      </View>
    </View>
  )
}

const rowKey = (row: PlainLogRow): string => row.key
const FROM_THE_END = { startRenderingFromBottom: true } as const

interface EarlierState {
  readonly firstLine: number | undefined
  readonly hasEarlier: boolean
  readonly loadingEarlier: boolean
  readonly onLoadEarlier: (() => void) | undefined
}

/**
 * Asks for the earlier lines once at a time. A scroll does not ask twice for the same first line, so a caller that failed
 * is not asked again at every pixel; the link always asks, and so does a scroll after a load that ended.
 */
function useAskEarlier({ firstLine, hasEarlier, loadingEarlier, onLoadEarlier }: EarlierState): (by: 'scroll' | 'link') => void {
  const askedAt = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (!loadingEarlier) askedAt.current = undefined
  }, [loadingEarlier])
  return (by) => {
    if (!hasEarlier || loadingEarlier || (by === 'scroll' && askedAt.current === firstLine)) return
    askedAt.current = firstLine
    onLoadEarlier?.()
  }
}

/** Brings the match the person is on into view, when it becomes another one: lines that arrive do not move them. */
function useShowMatch(list: React.RefObject<FlashListRef<PlainLogRow> | null>, rows: readonly PlainLogRow[], { current }: PlainLogSearch): void {
  const latestRows = useRef(rows)
  useEffect(() => {
    latestRows.current = rows
  }, [rows])
  const lineId = current?.lineId
  const start = current?.start
  useEffect(() => {
    if (lineId === undefined || start === undefined) return
    const index = rowOfMatch(latestRows.current, { lineId, start })
    if (index !== -1) void list.current?.scrollToIndex({ index, viewPosition: RESULT_AT, animated: false })
  }, [list, lineId, start])
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: SPACING.md },
  bar: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  field: { flex: 1, minWidth: 0 },
  info: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, minHeight: 20 },
  infoText: { flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.size.sm },
  link: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
  box: { flex: 1, minHeight: 0, borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.lg, overflow: 'hidden' },
  content: { padding: SPACING.lg },
})
