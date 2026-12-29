/**
 * Timeline — the core, as a plugin mounts it.
 *
 * Items in, one scroller out: the day strip's vertical time axis with a card
 * per entry (or merged cards, when asked), a Filters button that covers the body
 * with the consumer's own panel, and a window that says which stretch of time
 * the axis spans. Nothing here names a camera: the cards draw what the
 * consumer's renderers return, and a press hands back the consumer's own item.
 *
 * The camera timeline composes the same pieces (`TimelineScroller`,
 * `placeCards`, `TimelineBodyHost`) with its playback machine on top; this is
 * the same axis without one — newest entry at the top, scroll down to go back
 * in time, no cursor.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'

import { log } from '../lib/logger.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING } from '../theme/tokens.js'
import { FilterChip } from '../components/ui/FilterChip.js'
import type { ClusterCardThumbArgs } from './ClusterCard.js'
import { clusterCardHeight } from './cluster-frame-box.js'
import type { ObjectEvent, PositionedCluster } from './event-cluster.js'
import { DEFAULT_ZOOM_INDEX, clampZoomIndex } from './zoom-levels.js'
import { TimelineScroller } from './TimelineScroller.js'
import { TimelineZoomControls, zoomControlsBottomInset } from './TimelineZoomControls.js'
import { renderItemThumb } from './TimelineItemThumb.js'
import { timelineItemToEvent, type TimelineItem } from './timeline-item.js'
import { TimelineBodyHost } from './TimelineBodyHost.js'
import { dayToLoad, mergePagedItems } from './timeline-day-paging.js'
import { placeCards } from './timeline-placement.js'

/** The stretch of time the axis spans: `toMs` is the top edge, `fromMs` the bottom. */
export interface TimelineWindow {
  readonly fromMs: number
  readonly toMs: number
}

/** What a custom card picture is handed. */
export interface TimelineThumbArgs {
  readonly item: TimelineItem
  readonly width: number
  readonly height: number
}

/** The consumer's Filters panel: drawn over the timeline, closed with the handed callback. */
export interface TimelineFilters {
  /** The chip's own words, already translated by the consumer. */
  readonly label: string
  /** The chip is drawn active (a filter is applied). */
  readonly active: boolean
  readonly render: (close: () => void) => React.ReactNode
}

export interface TimelineProps {
  readonly items: readonly TimelineItem[]
  readonly window: TimelineWindow
  /** `true` folds near neighbours into one card; `false` (default) keeps one card per item. */
  readonly merge?: boolean
  /** The picture in a card; default is the still the item's `thumbnail` names, else the glyph of its kind. */
  readonly renderThumb?: (args: TimelineThumbArgs) => React.JSX.Element
  /** The card's caption; default is the item's caption or kind. */
  readonly captionFor?: (item: TimelineItem) => string
  /**
   * Draw each card as the camera timeline's card does: a horizontally scrollable row with one
   * thumbnail per entry of the cluster (`renderThumb` is called per entry, `onItemPress` names the
   * entry pressed). `false` keeps the single 16:9 picture. Default: the value of `merge`, because
   * only a merged card holds more than one entry. Host API 16.
   */
  readonly thumbRow?: boolean
  /** Plain cards: no tilt and a neutral border (the kind colour stays on the caption's dot). Default off. */
  readonly flat?: boolean
  /** A card was pressed; `item` is the one pressed (the anchor of a merged card). */
  readonly onItemPress?: (item: TimelineItem) => void
  /**
   * A hold on one entry's thumbnail (host API 16): the place to offer share or download of that entry's
   * picture. `item` is the entry held. The camera's own action menu never opens on a plugin timeline.
   * A card that holds it is a thumbnail row, so this turns `thumbRow` on unless it is set to `false`.
   */
  readonly onLongPressEntry?: (item: TimelineItem) => void
  readonly filters?: TimelineFilters
  /** Zoom level (index into the camera zoom table); default is the camera's default. With `zoomControls` it is the starting level. */
  readonly zoomIndex?: number
  /**
   * Draw the camera timeline's `−` range `+` over the axis (host API 16). The Timeline then keeps the level
   * itself, starting at `zoomIndex` and stepping the camera's own ladder; a new `zoomIndex` prop resets it.
   */
  readonly zoomControls?: boolean
  /** Drawn over the empty axis (loading, empty, failed): the consumer says which. */
  readonly overlay?: React.ReactNode
  /**
   * Day paging. Called with a local midnight when the scroll comes within a viewport of the oldest
   * end, for the day just older than the axis (the first call is for the day before `window.fromMs`).
   * The items it returns join `items` and the axis grows by that day, so the consumer needs no
   * window of its own beyond the first page. Once per day, never twice at once, at most 30 days.
   * A new function identity means a new query: the paged days are dropped and paging starts over,
   * so memoise it. A rejected day is not asked for again until then; `onLoadDayError` says so.
   */
  readonly loadDay?: (dayStartMs: number) => Promise<readonly TimelineItem[]>
  readonly onLoadDayError?: (dayStartMs: number, error: unknown) => void
}

interface PagedState {
  /** The `loadDay` these days answer. */
  readonly owner: TimelineProps['loadDay']
  readonly days: ReadonlyMap<number, readonly TimelineItem[]>
}
interface PagingSession {
  readonly owner: TimelineProps['loadDay']
  readonly requested: Set<number>
  inFlight: boolean
  /** The query changed or the timeline unmounted: nothing this session started may land. */
  dead: boolean
}
const NO_PAGED_DAYS: ReadonlyMap<number, readonly TimelineItem[]> = new Map()

const MIN_CARD_PX = 8
const CARD_WIDTH_FRACTION = 0.7
const GAP_FRACTION = 0.08

export function Timeline({
  items,
  window,
  merge = false,
  renderThumb,
  captionFor,
  flat = false,
  thumbRow,
  onItemPress,
  onLongPressEntry,
  filters,
  zoomIndex = DEFAULT_ZOOM_INDEX,
  zoomControls = false,
  overlay,
  loadDay,
  onLoadDayError,
}: TimelineProps): React.JSX.Element {
  const { colors } = useTheme()
  const [box, setBox] = useState({ width: 0, height: 0 })
  const [panelOpen, setPanelOpen] = useState(false)
  const [stepped, setStepped] = useState<{ readonly from: number; readonly index: number } | null>(null)
  // The level the consumer set wins again the moment it changes it.
  const zoom = clampZoomIndex(zoomControls && stepped !== null && stepped.from === zoomIndex ? stepped.index : zoomIndex)
  const onZoomStep = useCallback((index: number): void => setStepped({ from: zoomIndex, index }), [zoomIndex])
  const row = thumbRow ?? (merge || onLongPressEntry !== undefined)

  const onBodyLayout = useCallback((e: LayoutChangeEvent): void => {
    const { width, height } = e.nativeEvent.layout
    setBox((prev) => (prev.width === width && prev.height === height ? prev : { width, height }))
  }, [])

  // Day paging. The paged days belong to the `loadDay` that asked for them (`owner`), so a new
  // query reads as empty in the SAME render it arrives in, and the latches live in a session that
  // is replaced with it: a stale answer or request can never reach the new axis.
  const [pagedState, setPagedState] = useState<PagedState>(() => ({ owner: undefined, days: new Map() }))
  const paged = pagedState.owner === loadDay ? pagedState.days : NO_PAGED_DAYS
  const sessionRef = useRef<PagingSession | null>(null)
  const offsetRef = useRef(0)
  const onLoadDayErrorRef = useRef(onLoadDayError)
  onLoadDayErrorRef.current = onLoadDayError
  useEffect(() => {
    if (sessionRef.current !== null) sessionRef.current.dead = false
    return () => {
      if (sessionRef.current !== null) sessionRef.current.dead = true
    }
  }, [])

  const oldestEdgeMs = useMemo(
    () => (paged.size === 0 ? window.fromMs : Math.min(window.fromMs, ...paged.keys())),
    [paged, window.fromMs],
  )
  const allItems = useMemo(() => mergePagedItems(items, paged), [items, paged])
  const byId = useMemo(() => new Map(allItems.map((item) => [item.id, item])), [allItems])
  const events = useMemo(() => allItems.map(timelineItemToEvent), [allItems])

  const maybeLoadDay = useCallback((): void => {
    if (loadDay === undefined) return
    let session = sessionRef.current
    if (session === null || session.owner !== loadDay) {
      if (session !== null) session.dead = true
      session = { owner: loadDay, requested: new Set(), inFlight: false, dead: false }
      sessionRef.current = session
      offsetRef.current = 0
    }
    if (session.inFlight) return
    const day = dayToLoad({
      offsetY: offsetRef.current,
      viewportHeightPx: box.height,
      topMs: window.toMs,
      zoomIndex: zoom,
      oldestEdgeMs,
      pagedDays: paged.size,
    })
    if (day === null || session.requested.has(day)) return
    const own = session
    own.requested.add(day)
    own.inFlight = true
    // `Promise.resolve().then`: a loadDay that throws before returning a promise rejects too.
    Promise.resolve()
      .then(() => loadDay(day))
      .then(
        (loaded) => {
          if (own.dead) return
          own.inFlight = false
          setPagedState((prev) => ({
            owner: loadDay,
            days: new Map(prev.owner === loadDay ? prev.days : NO_PAGED_DAYS).set(day, loaded),
          }))
        },
        (error: unknown) => {
          if (own.dead) return
          own.inFlight = false
          log.warn('timeline', 'loadDay failed', { dayStartMs: day, error: String(error) })
          try {
            onLoadDayErrorRef.current?.(day, error)
          } catch (handlerError) {
            log.warn('timeline', 'onLoadDayError threw', { dayStartMs: day, error: String(handlerError) })
          }
        },
      )
  }, [loadDay, box.height, window.toMs, zoom, oldestEdgeMs, paged.size])

  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>): void => {
      offsetRef.current = e.nativeEvent.contentOffset.y
      maybeLoadDay()
    },
    [maybeLoadDay],
  )
  // A short axis never scrolls: ask again whenever the geometry or the paged set changes.
  useEffect(() => {
    maybeLoadDay()
  }, [maybeLoadDay])

  const cardWidth = box.width > 0 ? Math.round(box.width * CARD_WIDTH_FRACTION) : 0
  // Row cards use the panel's height. Otherwise these are clips-mode cards (one 16:9 picture plus its caption strip), so the slot is sized for that:
  // the gallery height (162) is shorter than a clips pill from a 266 px card up and clipped its bottom, caption included.
  const sizePx = Math.max(MIN_CARD_PX, clusterCardHeight(cardWidth, !row))
  const gapPx = Math.round(sizePx * GAP_FRACTION)

  const clusters = useMemo(
    () => placeCards(events, { merge, topMs: window.toMs, zoomIndex: zoom, sizePx, gapPx }),
    [events, merge, window.toMs, zoom, sizePx, gapPx],
  )

  const handleThumb = useMemo(
    () =>
      renderThumb === undefined
        ? renderItemThumb
        : ({ event, width, height }: ClusterCardThumbArgs): React.JSX.Element => {
            const item = byId.get(event.id)
            return item === undefined ? <View style={{ width, height }} /> : renderThumb({ item, width, height })
          },
    [renderThumb, byId],
  )
  const handleCaption = useMemo(
    () =>
      captionFor === undefined
        ? undefined
        : (event: ObjectEvent): string => {
            const item = byId.get(event.id)
            return item === undefined ? '' : captionFor(item)
          },
    [captionFor, byId],
  )
  const handlePress = useCallback(
    (event: ObjectEvent, _cluster: PositionedCluster): void => {
      const item = byId.get(event.id)
      if (item !== undefined) onItemPress?.(item)
    },
    [byId, onItemPress],
  )
  const handleLongPress = useMemo(
    () =>
      onLongPressEntry === undefined
        ? undefined
        : (event: ObjectEvent): void => {
            const item = byId.get(event.id)
            if (item !== undefined) onLongPressEntry(item)
          },
    [byId, onLongPressEntry],
  )
  const closePanel = useCallback((): void => setPanelOpen(false), [])

  const dayWindow = useMemo(() => ({ from: oldestEdgeMs, to: window.toMs }), [oldestEdgeMs, window.toMs])

  return (
    <View style={styles.root}>
      {filters === undefined ? null : (
        <View style={styles.toolbar}>
          <FilterChip
            label={filters.label}
            active={filters.active || panelOpen}
            onPress={() => setPanelOpen((open) => !open)}
          />
        </View>
      )}
      <TimelineBodyHost
        chromeHidden={false}
        panelOpen={panelOpen}
        panel={
          panelOpen && filters !== undefined ? (
            <View style={[styles.panel, { backgroundColor: colors.background }]}>{filters.render(closePanel)}</View>
          ) : null
        }
      >
        <View style={styles.body} onLayout={onBodyLayout}>
          <TimelineScroller
            topMs={window.toMs}
            zoomIndex={zoom}
            dayWindow={dayWindow}
            clusters={clusters}
            activity={EMPTY_ACTIVITY}
            showMotionLane={false}
            showAudioLane={false}
            cardWidth={cardWidth}
            viewportHeight={box.height}
            indicatorOffsetPx={0}
            isLive
            hideActivity
            contentBottomInset={zoomControls ? zoomControlsBottomInset() : 0}
            enableClusterActions={row}
            onClusterLongPress={handleLongPress}
            onScroll={onScroll}
            onClusterPress={handlePress}
            renderThumb={handleThumb}
            captionFor={handleCaption}
            flatCards={flat}
          />
          {zoomControls ? <TimelineZoomControls zoomIndex={zoom} onZoomIndexChange={onZoomStep} /> : null}
          {overlay === undefined ? null : (
            <View style={styles.overlay} pointerEvents="box-none">
              {overlay}
            </View>
          )}
        </View>
      </TimelineBodyHost>
    </View>
  )
}

const EMPTY_ACTIVITY = { recording: [], motion: [], audio: [] } as const

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0 },
  toolbar: { flexDirection: 'row', paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm },
  body: { flex: 1, minHeight: 0 },
  panel: { flex: 1 },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
