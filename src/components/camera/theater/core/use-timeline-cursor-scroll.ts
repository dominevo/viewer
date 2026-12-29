/**
 * use-timeline-cursor-scroll — keeps the list under the playhead.
 *
 * Owned by the timeline core: the follower that scrolls the list to the epoch
 * the playback machine moved to, the re-anchor when the range or the axis
 * changes, the one deliberate centring at a tap, and the go-to-live snap. All
 * of them move the LIST and never the playback pointer, through `scrollListTo`.
 */
import { useCallback, useEffect, useRef, type RefObject } from 'react'

import type { PlaybackMachineMode } from '@dominevo/ui-library/playback'
import { mappedEpochToOffset, type TimelineEpochMap } from '../../../../timeline/timeline-geometry.js'
import {
  cardCenterScrollOffsetPx,
  holdsTapPlacement,
  type TapPlacement,
} from '../timeline-card-centering.js'
import type { PositionedCluster } from '../../../../timeline/event-cluster.js'

export interface TimelineCursorScrollInput {
  readonly mode: PlaybackMachineMode
  readonly activeEpoch: number | null
  readonly topMs: number
  readonly zoomIndex: number
  readonly epochMap: TimelineEpochMap | null
  readonly scrollListTo: (offsetY: number, animated: boolean) => void
  readonly onGoLive: () => void
  readonly lastScrubEpochRef: RefObject<number | null>
  readonly indicatorPx: number
  readonly viewportHeight: number
  /** Whether a mark is drawn on the glass (the surface's `playhead` verdict). */
  readonly cursorDrawn: boolean
}

export interface TimelineCursorScroll {
  /** Where a tap placed the list; the host clears it when it seeks elsewhere. */
  readonly tapPlacementRef: RefObject<TapPlacement | null>
  readonly centreTappedCard: (cluster: PositionedCluster) => void
  readonly handleGoToLive: () => void
}

export function useTimelineCursorScroll({
  mode,
  activeEpoch,
  topMs,
  zoomIndex,
  epochMap,
  scrollListTo,
  onGoLive,
  lastScrubEpochRef,
  indicatorPx,
  viewportHeight,
  cursorDrawn,
}: TimelineCursorScrollInput): TimelineCursorScroll {
  // Keep the scrub/playhead epoch under the indicator when the range ladder
  // moves (Auto or a manual pick). Without this the new pxPerHour leaves the
  // same scroll offset pointing at a different moment.
  const prevZoomForScrollRef = useRef(zoomIndex)
  useEffect(() => {
    if (prevZoomForScrollRef.current === zoomIndex) return
    prevZoomForScrollRef.current = zoomIndex
    const epoch = lastScrubEpochRef.current ?? activeEpoch ?? topMs
    scrollListTo(mappedEpochToOffset(epoch, topMs, zoomIndex, epochMap), false)
  }, [zoomIndex, topMs, epochMap, scrollListTo, activeEpoch])

  // ─── "si centri per mostrarla in mezzo" ─────────────────────────────────
  //
  // > *"vorrei che al click su una clip la timeline si centri per mostrarla in
  // > mezzo"* — the operator, 2026-09-23.
  //
  // ONE deliberate move, at the tap, and nothing afterwards. The rule and the
  // geometry it is derived from are `timeline-card-centering.ts`; this is the
  // dispatch, and it goes through `scrollListTo` for a reason that is the
  // whole point of the file arm: it moves the LIST without touching the
  // playback pointer. A file clip leaves `activeClipId` null and detaches the
  // machine (D570), so an `onSeek` here would seek the recorded session behind
  // the picture — the defect `clip-tap.ts` exists to prevent.
  //
  // `tapPlacementRef` is what makes the move survive on the SEEK arm: see the
  // follower below.
  const tapPlacementRef = useRef<TapPlacement | null>(null)
  const centreTappedCard = useCallback(
    (cluster: PositionedCluster): void => {
      const offset = cardCenterScrollOffsetPx({
        cardTopPx: cluster.topPx,
        cardHeightPx: cluster.heightPx,
        indicatorOffsetPx: indicatorPx,
        viewportHeightPx: viewportHeight,
        // The ONE authority on whether there is a mark on the glass (D606) —
        // a body of files draws none, so "in mezzo" is the viewport's middle.
        cursorDrawn,
      })
      // `null` = an unmeasured body. Do nothing rather than scroll to a
      // position derived from a measurement that does not exist (D393).
      if (offset === null) return
      scrollListTo(offset, true)
    },
    [indicatorPx, viewportHeight, cursorDrawn, scrollListTo],
  )

  const handleGoToLive = useCallback(() => {
    tapPlacementRef.current = null
    scrollListTo(0, true)
    onGoLive() // remount the player back to the live edge (not just scroll)
  }, [onGoLive, scrollListTo])

  // ─── Auto-follow: the machine moved the position (playback advancing / a seek
  // landed) → scroll to it. Only during 'playback' — while 'seeking' the USER
  // drives the list, and while 'live' offset 0 already tracks the advancing edge.
  useEffect(() => {
    if (mode !== 'playback') return
    if (activeEpoch === null) return
    // …unless a tap has just PLACED the list and the playhead is still inside
    // the clip that tap asked for. The follower's target is the epoch's
    // offset, which for a clip's start IS the card's bottom edge — so without
    // this the centring above would be undone on the first position report
    // and read as a bounce, not a move. The hold is bounded by the clip's own
    // window (`holdsTapPlacement`): the moment playback runs past it the
    // sequencer, not the operator, chose what is on screen, and the follower
    // takes the list back — which is what brings the next card into view.
    if (holdsTapPlacement(tapPlacementRef.current, activeEpoch)) return
    tapPlacementRef.current = null
    scrollListTo(mappedEpochToOffset(activeEpoch, topMs, zoomIndex, epochMap), false)
  }, [mode, activeEpoch, topMs, zoomIndex, scrollListTo, epochMap])

  // ─── A held CLIP gets no follow, and its scroll commands nothing ────────
  //
  // > *"Rimuoviamo decisamente il cursore per la modalità clip e l'hook dello
  // > scroll, anche verso il live, non deve fare alcuna azione"* — the
  // > operator, 2026-09-23, after a day of it on his phone.
  //
  // There WAS a second follower here (`clip-follow.ts`, deleted with this
  // note): while a native file held the frame the list scrolled itself so the
  // running clip's instant sat on the cursor, a finger broke the hook, and the
  // cursor pill offered it back. It worked as designed and the design was
  // wrong — a follow that moves the list while the operator is reading it
  // fights the one gesture the surface is for, which is finding the NEXT clip.
  //
  // So on this surface the list is inert in both directions: nothing scrolls
  // it but the finger, and the finger commands nothing. The scrub was already
  // refused at the source (`clipsSurface.scrub`); the live-edge SNAP is
  // refused with it just below — scrolling to the top of a clip list must not
  // remount the player onto the live stream, which is the "anche verso il
  // live" half of the verdict.
  //
  // The effect ABOVE is untouched: a DERIVED clip is played by seeking our own
  // footage, so it is the machine's `playback` follower on the epoch axis, and
  // there a drag really is a seek.

  // ─── Changing AXIS re-anchors the list on the current position ───────────
  //
  // The linear day and the compressed clips axis share no geometry: an offset
  // that reads 14:07 on one is the oldest clip on the other, and the compressed
  // axis is a few hundred px where the linear one is thousands. The surviving
  // scroll offset is therefore CLAMPED by the ScrollView the instant the axis
  // changes, which emits a scroll event that `use-timeline-scrub` cannot tell
  // from a finger — so it began a scrub and committed a seek. Tapping the
  // clapperboard while watching 14:07 threw the player onto last night's oldest
  // clip; leaving clips mode threw it somewhere else again.
  //
  // `scrollListTo` marks the scroll as OURS, and that is the point: the clamp
  // that follows is then not read as a scrub. Triggered on the AXIS, not on the
  // mode flag — the axis is null until the first clip is derived, so a list
  // that arrives after the toggle changes the geometry a second time.
  const compressedAxis = epochMap !== null
  const compressedAxisRef = useRef(compressedAxis)
  useEffect(() => {
    if (compressedAxisRef.current === compressedAxis) return
    compressedAxisRef.current = compressedAxis
    // The axis a tap placed the list on no longer exists; its offsets mean
    // nothing here.
    tapPlacementRef.current = null
    scrollListTo(mappedEpochToOffset(activeEpoch ?? topMs, topMs, zoomIndex, epochMap), false)
  }, [compressedAxis, activeEpoch, topMs, zoomIndex, epochMap, scrollListTo])

  return { tapPlacementRef, centreTappedCard, handleGoToLive }
}
