/**
 * TimelineKeyControl — the timeline's keyboard, in a browser (planning#1722): a slider whose value is the time under the
 * playhead. Arrows move it one second, with Shift ten.
 *
 * A layer of its own over the list and not the list itself: a slider hides what is inside it from a screen reader, and
 * the list holds the event cards. It draws nothing but its focus ring and lets every press through. Its value does not
 * run with the player: a screen reader would read every second of it.
 */
import React, { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { StyleSheet, View, type KeyDownEvent, type ViewInstance } from 'react-native'
import { useTranslation } from 'react-i18next'

import { currentDateLocale } from '../../../lib/date-locale.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { keyStepMs } from './timeline-steps.js'

export const TIMELINE_KEY_CONTROL_TEST_ID = 'timeline-key-control'

/** What a screen reader is told. It follows the person's own steps and drags, never the running player. */
export interface SpokenPosition {
  /** `null` at the live edge. */
  readonly positionMs: number | null
  /** The live edge at that moment: the far end of the slider. */
  readonly topMs: number
}

/** Stepping the position by a time: absent wherever the list has no position to step. */
export interface TimelineStepsBinding {
  readonly stepBy: (deltaMs: number, held: boolean) => void
  readonly endHeldStep: () => void
  readonly spoken: SpokenPosition
  /** Brings `spoken` up to where the player is now. */
  readonly speakPosition: () => void
  readonly oldestMs: number
}

export interface TimelineKeyControlHandle {
  /** After a press with the mouse: the arrows then work, and no ring is drawn for it. */
  readonly focus: () => void
}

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

export const TimelineKeyControl = forwardRef<TimelineKeyControlHandle, { readonly steps: TimelineStepsBinding }>(function TimelineKeyControl({ steps }, ref): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const viewRef = useRef<ViewInstance>(null)
  const [ring, setRing] = useState(false)
  const element = (): HTMLElement | null => {
    const node: unknown = viewRef.current
    return node instanceof HTMLElement ? node : null
  }
  useImperativeHandle(ref, () => ({ focus: () => element()?.focus({ preventScroll: true }) }), [])
  const { positionMs, topMs } = steps.spoken

  const onKeyDown = (event: KeyDownEvent): void => {
    const node = element()
    const deltaMs = keyStepMs(event.nativeEvent)
    if (deltaMs === null || node === null || isCovered(node)) return
    event.preventDefault()
    setRing(true)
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
      aria-valuemax={seconds(topMs)}
      aria-valuenow={seconds(positionMs ?? topMs)}
      aria-valuetext={positionMs === null ? t('v2.theater.live') : spokenTime(positionMs)}
      onKeyDown={onKeyDown}
      onKeyUp={steps.endHeldStep}
      onFocus={() => {
        setRing(element()?.matches(':focus-visible') === true)
        steps.speakPosition()
      }}
      onBlur={() => {
        setRing(false)
        steps.endHeldStep()
      }}
      style={[styles.layer, { outlineColor: colors.primary, outlineWidth: ring ? RING_PX : 0 }]}
    />
  )
})

const RING_PX = 2

const styles = StyleSheet.create({
  // The outline is always ours: left to the browser it is drawn in the browser's own colour, whatever its width.
  layer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, pointerEvents: 'none', outlineStyle: 'solid', outlineOffset: -RING_PX },
})
