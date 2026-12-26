/**
 * ClimateDial — the round control of a thermostat, as the hub's web card draws it (planning#1639, D1275): the track is always
 * grey, only the stretch from the room to the target has the colour, filled while the device works and an outline while it
 * waits; dry and fan-only are a thin line; a low and a high setpoint are a band with two handles.
 *
 * Only a finger put down on a handle moves it, so a scroll that starts on the dial sends nothing; the value is sent once,
 * when it is let go. The minus and the plus under it are the same command for who cannot drag.
 */
import React, { useEffect, useRef, useState } from 'react'
import { Platform, StyleSheet, Text, View, type GestureResponderEvent, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import Svg, { Circle, Path } from 'react-native-svg'
import type { HeroAction } from '@dominevo/types'

import { CatalogIcon } from '../components/CatalogIcon.js'
import { beginControlDrag, endControlDrag } from '../components/ui/control-drag-lock.js'
import type { DeviceTone } from '../hero/device-tone.js'
import { toneColor, heroText, type HeroLocale } from '../hero/hero-view.js'
import { Droplets } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { ICON, SPACING, TABULAR, TYPOGRAPHY } from '../theme/tokens.js'
import { levelText, stepFrom } from './adjust-model.js'
import { StepLine } from './Adjustments.js'
import type { ClimateBand, Scale } from './climate-part.js'
import { CommandFailure } from './CommandFailure.js'
import { arcPath, bandWith, DIAL, dialDrawing, handleUnder, partOfArc, pointAt, valueUnder } from './dial-model.js'
import { PageCard } from './PageCard.js'
import { TARGET_ID } from './page-compose.js'
import { BAND_ID, type ClimateView } from './page-model.js'
import type { PageCommands } from './use-page-commands.js'

const DEGREES = '°'
const TRACK = 10
/** What hollows the stretch of a device that waits. */
const CORE = 6
const RING = 3
const MARKER = 5
const HANDLE = 9
/** On the screen: a finger is wider than the handle. */
const REACH = 28
const BOX = 220

interface Handle {
  readonly end: 'target' | 'low' | 'high'
  readonly value: number
}

export interface ClimateDialProps {
  readonly view: ClimateView
  readonly icon: string
  readonly locale: HeroLocale
  readonly commands: PageCommands
  readonly tone: DeviceTone
  readonly offline: boolean
  readonly held: ReadonlySet<string>
}

export function ClimateDial({ view, icon, locale, commands, tone, offline, held }: ClimateDialProps): React.JSX.Element | null {
  const { t, i18n } = useTranslation()
  const { colors } = useTheme()
  const { part, target, bandSettable } = view
  const [moved, setMoved] = useState<Handle | null>(null)
  const { band } = part
  // The gate leaves no control and keeps the value.
  const aim = target?.value ?? part.target?.value ?? null
  const scale: Scale | null = band ?? target ?? part.target
  const degrees = (value: number | null): string => levelText(value, DEGREES, i18n.language, scale?.step ?? 1, part.precision)
  const waits = commands.runningId !== null || offline
  const movable = band === null ? target !== null && !held.has(TARGET_ID) && !waits : bandSettable && !held.has(BAND_ID) && !waits

  const ends = band === null ? null : moved === null || moved.end === 'target' ? { low: band.low, high: band.high } : bandWith(band, moved.end, moved.value)
  const shownAim = moved?.end === 'target' ? moved.value : aim
  const handles: readonly Handle[] = ends !== null ? [{ end: 'low', value: ends.low }, { end: 'high', value: ends.high }] : shownAim === null ? [] : [{ end: 'target', value: shownAim }]

  const sendBand = (from: ClimateBand, next: { readonly low: number; readonly high: number }): void => {
    if (from.call === null || (next.low === from.low && next.high === from.high)) return
    const word = t('v2.devicePage.climate.range')
    const action: HeroAction = { id: BAND_ID, label: { en: word, it: word }, icon: 'thermometer', call: { ...from.call, args: { ...from.call.args, [from.lowArg]: next.low, [from.highArg]: next.high } }, emphasis: 'normal', confirm: null }
    void commands.run(BAND_ID, action)
  }
  const commit = (handle: Handle): void => {
    if (handle.end === 'target') {
      if (target !== null && handle.value !== target.value) void commands.set(target, handle.value)
    } else if (band !== null) sendBand(band, bandWith(band, handle.end, handle.value))
  }
  const touch = useDialTouch({ handles, scale, enabled: movable, onMove: setMoved, onCommit: commit })

  const nothing = aim === null && band === null && part.current === null
  if (nothing && (part.unread !== null || part.valve !== null || part.dial === 'stretch')) return null

  const paint = toneColor(tone, colors)
  const { stretch, hollow, line: thin, room } = dialDrawing({ part, scale, aim: shownAim, ends, coloured: tone !== 'muted' && !offline })
  const roomAt = room === null ? null : pointAt(room)
  const large = ends === null ? (shownAim ?? part.current) : part.current
  const now = ends === null && shownAim !== null ? part.current : null
  const ink = offline || held.has(TARGET_ID) ? colors.foregroundMuted : colors.foreground
  const line = (id: string, label: string, value: number, bounds: Scale, onStep: (next: number) => void): React.JSX.Element => {
    const at = { ...bounds, value }
    return <StepLine id={id} label={label} text={degrees(value)} down={stepFrom(at, -1)} up={stepFrom(at, 1)} busy={commands.runningId === (band === null ? TARGET_ID : BAND_ID)} disabled={!movable} onStep={onStep} />
  }
  return (
    <PageCard testID="device-page-climate">
      <View style={styles.box} {...touch.handlers} onLayout={touch.onLayout} testID="device-page-dial">
        <Svg width="100%" height="100%" viewBox={`0 0 ${DIAL.size} ${DIAL.size}`} style={styles.inert}>
          <Path d={arcPath(0, 1) ?? ''} stroke={colors.border} strokeWidth={TRACK} fill="none" />
          {thin ? <Path d={arcPath(0, 1) ?? ''} stroke={paint} strokeWidth={RING} fill="none" /> : null}
          {stretch === null ? null : <Path d={stretch} stroke={paint} strokeWidth={TRACK} fill="none" />}
          {!hollow || stretch === null ? null : <Path d={stretch} stroke={colors.background} strokeWidth={CORE} fill="none" />}
          {roomAt === null ? null : <Circle cx={roomAt.x} cy={roomAt.y} r={MARKER} fill={colors.background} stroke={colors.foregroundMuted} strokeWidth={2} />}
          {scale === null || !movable
            ? null
            : handles.map(({ end, value }) => {
                const at = pointAt(partOfArc(value, scale))
                return <Circle key={end} cx={at.x} cy={at.y} r={HANDLE} fill={colors.onPicture} stroke={colors.border} strokeWidth={1} />
              })}
        </Svg>
        <View style={[styles.centre, styles.inert]}>
          <Text style={[styles.large, TABULAR, { color: ink }]} testID="device-page-dial-value">
            {degrees(large)}
          </Text>
          {now === null ? null : <Text style={[styles.small, TABULAR, { color: colors.foregroundMuted }]}>{t('v2.devicePage.climate.now', { value: degrees(now) })}</Text>}
          {part.humidity === null ? null : (
            <View style={styles.humidity}>
              <Droplets size={ICON.sm} color={colors.info} />
              <Text style={[styles.small, TABULAR, { color: colors.foregroundMuted }]}>{levelText(Math.round(part.humidity), '%', i18n.language)}</Text>
            </View>
          )}
          <CatalogIcon iconKey={icon} size={ICON.lg} color={offline ? colors.foregroundDisabled : paint} />
        </View>
      </View>
      {target === null ? null : line(TARGET_ID, heroText(target.label, locale), shownAim ?? target.min, target, (value) => void commands.set(target, value))}
      {band === null || ends === null || !bandSettable
        ? null
        : (['low', 'high'] as const).map((end) => {
            const bounds = end === 'low' ? { min: band.min, max: band.high - band.step, step: band.step } : { min: band.low + band.step, max: band.max, step: band.step }
            return <React.Fragment key={end}>{line(`${BAND_ID}.${end}`, t(`v2.devicePage.climate.${end}`), ends[end], bounds, (value) => sendBand(band, bandWith(band, end, value)))}</React.Fragment>
          })}
      <CommandFailure id={TARGET_ID} commands={commands} />
      <CommandFailure id={BAND_ID} commands={commands} />
    </PageCard>
  )
}

interface DialTouch {
  readonly handles: readonly Handle[]
  readonly scale: Scale | null
  readonly enabled: boolean
  readonly onMove: (handle: Handle | null) => void
  readonly onCommit: (handle: Handle) => void
}

/** Where the finger went down in the drawing, where that was on the page, and which handle it holds. */
interface Down {
  readonly x: number
  readonly y: number
  readonly pageX: number
  readonly pageY: number
  readonly end: Handle['end']
}

function useDialTouch({ handles, scale, enabled, onMove, onCommit }: DialTouch) {
  const [side, setSide] = useState<number>(BOX)
  const down = useRef<Down | null>(null)
  const locked = useRef(false)
  const release = (): void => {
    if (!locked.current) return
    locked.current = false
    endControlDrag()
  }
  useEffect(() => release, [])
  const unit = DIAL.size / side
  const under = (from: Down, { pageX, pageY }: GestureResponderEvent['nativeEvent'], on: Scale): Handle => ({ end: from.end, value: valueUnder(from.x + (pageX - from.pageX) * unit, from.y + (pageY - from.pageY) * unit, on) })
  const end = (): void => {
    down.current = null
    release()
    onMove(null)
  }
  const handlers = {
    onStartShouldSetResponder: ({ nativeEvent }: GestureResponderEvent): boolean => {
      const [x, y] = [nativeEvent.locationX * unit, nativeEvent.locationY * unit]
      const alone = nativeEvent.touches.length <= 1
      const at = enabled && alone && scale !== null ? handleUnder(x, y, handles.map((h) => partOfArc(h.value, scale)), REACH * unit) : null
      const handle = at === null ? undefined : handles[at]
      down.current = handle === undefined ? null : { x, y, pageX: nativeEvent.pageX, pageY: nativeEvent.pageY, end: handle.end }
      return false
    },
    onMoveShouldSetResponder: (): boolean => down.current !== null && enabled,
    onResponderTerminationRequest: (): boolean => false,
    onResponderGrant: ({ nativeEvent }: GestureResponderEvent): void => {
      if (down.current === null || scale === null) return
      locked.current = true
      beginControlDrag()
      onMove(under(down.current, nativeEvent, scale))
    },
    onResponderMove: ({ nativeEvent }: GestureResponderEvent): void => {
      if (down.current !== null && scale !== null) onMove(under(down.current, nativeEvent, scale))
    },
    onResponderRelease: ({ nativeEvent }: GestureResponderEvent): void => {
      const from = down.current
      end()
      if (from !== null && scale !== null && enabled) onCommit(under(from, nativeEvent, scale))
    },
    // Taken away before it was let go: nothing was chosen.
    onResponderTerminate: end,
  }
  return { handlers, onLayout: (event: { readonly nativeEvent: { readonly layout: { readonly width: number } } }): void => setSide(event.nativeEvent.layout.width || BOX) }
}

/** In a browser a drag selects no words. */
const WEB: ViewStyle & { readonly userSelect?: 'none' } = Platform.OS === 'web' ? { userSelect: 'none' } : {}

const styles = StyleSheet.create({
  box: { width: BOX, height: BOX, alignSelf: 'center', ...WEB },
  inert: { pointerEvents: 'none' },
  centre: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', gap: SPACING.xs },
  large: { fontSize: TYPOGRAPHY.size.xxl, fontWeight: TYPOGRAPHY.weight.bold },
  small: { fontSize: TYPOGRAPHY.size.sm },
  humidity: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
})
