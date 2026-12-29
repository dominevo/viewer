/**
 * TimelineKeyControl — the timeline's keyboard, in a browser (planning#1722): a slider whose value is the time under the
 * playhead. Arrows move it one second, with Shift ten.
 *
 * A layer of its own over the list and not the list itself: a slider hides what is inside it from a screen reader, and
 * the list holds the event cards. It draws nothing but its focus ring and lets every press through. Its value does not
 * run with the player: a screen reader would read every second of it.
 */
import React, { useEffect, useRef, useState } from 'react'
import { StyleSheet, View, type KeyDownEvent, type ViewInstance } from 'react-native'
import { useTranslation } from 'react-i18next'

import { currentDateLocale } from '../../../lib/date-locale.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { keyStepMs } from './timeline-steps.js'

export const TIMELINE_KEY_CONTROL_TEST_ID = 'timeline-key-control'

/** Stepping the position by a time: absent wherever the list has no position to step. */
export interface TimelineStepsBinding {
  readonly stepBy: (deltaMs: number, held: boolean) => void
  readonly endHeldStep: () => void
  /** The time under the playhead; `null` at the live edge. */
  readonly positionMs: number | null
  readonly oldestMs: number
  readonly topMs: number
}

/** While the player runs the value is brought up to date this often. */
const SPOKEN_REFRESH_MS = 60_000
/** A step reaches the position when the player answers, and its last one after the steps have stopped. */
const OWN_STEP_MS = 600

const seconds = (ms: number): number => Math.floor(ms / 1_000)

function spokenTime(ms: number): string {
  return new Date(ms).toLocaleString(currentDateLocale(), {
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

/** An open panel covers the timeline and switches its pointer off; the keys follow. */
const isCovered = (node: HTMLElement): boolean =>
  node.parentElement !== null && getComputedStyle(node.parentElement).pointerEvents === 'none'

interface SpokenPosition {
  readonly spokenMs: number | null
  /** The person asked for a new value: a step, or the focus. */
  readonly refresh: () => void
}

/** The position as a screen reader is told it: at the person's own steps, otherwise at most once a minute. */
function useSpokenPosition(positionMs: number | null): SpokenPosition {
  const [spokenMs, setSpokenMs] = useState(positionMs)
  const spokenAtRef = useRef(Number.NEGATIVE_INFINITY)
  const askedAtRef = useRef(Number.NEGATIVE_INFINITY)
  useEffect(() => {
    const now = Date.now()
    if (now - askedAtRef.current > OWN_STEP_MS && now - spokenAtRef.current < SPOKEN_REFRESH_MS) return
    spokenAtRef.current = now
    setSpokenMs(positionMs)
  }, [positionMs])
  const refresh = (): void => {
    askedAtRef.current = Date.now()
    spokenAtRef.current = askedAtRef.current
    setSpokenMs(positionMs)
  }
  return { spokenMs, refresh }
}

export function TimelineKeyControl({ steps }: { readonly steps: TimelineStepsBinding }): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const viewRef = useRef<ViewInstance>(null)
  const [ring, setRing] = useState(false)
  const element = (): HTMLElement | null => {
    const node: unknown = viewRef.current
    return node instanceof HTMLElement ? node : null
  }
  const { spokenMs, refresh } = useSpokenPosition(steps.positionMs)

  const onKeyDown = (event: KeyDownEvent): void => {
    const node = element()
    const deltaMs = keyStepMs(event.nativeEvent)
    if (deltaMs === null || node === null || isCovered(node)) return
    event.preventDefault()
    setRing(true)
    refresh()
    steps.stepBy(deltaMs, true)
  }
  return (
    <View
      ref={viewRef}
      testID={TIMELINE_KEY_CONTROL_TEST_ID}
      tabIndex={0}
      role="slider"
      aria-label={t('v2.theater.timelineSlider')}
      aria-orientation="vertical"
      aria-valuemin={seconds(steps.oldestMs)}
      aria-valuemax={seconds(steps.topMs)}
      aria-valuenow={seconds(spokenMs ?? steps.topMs)}
      aria-valuetext={spokenMs === null ? t('v2.theater.live') : spokenTime(spokenMs)}
      onKeyDown={onKeyDown}
      onKeyUp={(event) => {
        if (keyStepMs(event.nativeEvent) !== null) refresh()
        steps.endHeldStep()
      }}
      onFocus={() => {
        setRing(element()?.matches(':focus-visible') === true)
        refresh()
      }}
      onBlur={() => {
        setRing(false)
        steps.endHeldStep()
      }}
      style={[styles.layer, { outlineColor: colors.primary, outlineWidth: ring ? RING_PX : 0 }]}
    />
  )
}

const RING_PX = 2

const styles = StyleSheet.create({
  // The outline is always ours: left to the browser it is drawn in the browser's own colour, whatever its width.
  layer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, pointerEvents: 'none', outlineStyle: 'solid', outlineOffset: -RING_PX },
})
