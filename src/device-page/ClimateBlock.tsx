/** The thermostat of a device page: its dial with the target or the room in the middle, and the minus and the plus of each setpoint. */
import React, { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { CatalogIcon } from '../components/CatalogIcon.js'
import { ClimateDial, type ClimateDialValue } from '../components/ui/ClimateDial.js'
import { bandWith } from '../components/ui/climate-dial-model.js'
import type { DeviceTone } from '../hero/device-tone.js'
import { toneColor, heroText, type HeroLocale } from '../hero/hero-view.js'
import { Droplets } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { ICON, SPACING, TABULAR, TYPOGRAPHY } from '../theme/tokens.js'
import { levelText, stepFrom } from './adjust-model.js'
import { StepLine } from './Adjustments.js'
import { BAND_ID, type BandEnds, type ClimateBand, type Scale } from './climate-part.js'
import { CommandFailure } from './CommandFailure.js'
import { PageCard } from './PageCard.js'
import { TARGET_ID } from './page-compose.js'
import type { ClimateView } from './page-model.js'
import type { PageCommands } from './use-page-commands.js'

const DEGREES = '°'

export interface ClimateBlockProps {
  readonly view: ClimateView
  readonly icon: string
  readonly locale: HeroLocale
  readonly commands: PageCommands
  readonly tone: DeviceTone
  readonly offline: boolean
  readonly held: ReadonlySet<string>
}

export function ClimateBlock({ view, icon, locale, commands, tone, offline, held }: ClimateBlockProps): React.JSX.Element | null {
  const { t, i18n } = useTranslation()
  const { colors } = useTheme()
  const { part, target, bandSettable } = view
  const [moved, setMoved] = useState<ClimateDialValue | null>(null)
  const { band } = part
  // The gate leaves no control and keeps the value.
  const aim = target?.value ?? part.target?.value ?? null
  const scale: Scale | null = band ?? target ?? part.target
  const degrees = (value: number | null): string => levelText(value, DEGREES, i18n.language, scale?.step ?? 1, part.precision)
  const waits = commands.runningId !== null || offline
  const movable = band === null ? target !== null && !held.has(TARGET_ID) && !waits : bandSettable && !held.has(BAND_ID) && !waits

  const ends: BandEnds | null = band === null ? null : moved?.kind === 'band' ? moved : band
  const shownAim = moved?.kind === 'target' ? moved.target : aim

  const sendBand = (from: ClimateBand, next: BandEnds): void => {
    if (from.call === null || (next.low === from.low && next.high === from.high)) return
    void commands.setBand(t('v2.devicePage.climate.range'), { ...from.call, args: { ...from.call.args, [from.lowArg]: next.low, [from.highArg]: next.high } }, next)
  }
  const commit = (value: ClimateDialValue): void => {
    if (value.kind === 'target') {
      if (target !== null && value.target !== target.value) void commands.set(target, value.target)
    } else if (band !== null) sendBand(band, { low: value.low, high: value.high })
  }

  const nothing = aim === null && band === null && part.current === null
  if (nothing && (part.unread !== null || part.valve !== null || part.dial === 'stretch')) return null

  const paint = toneColor(tone, colors)
  const coloured = tone !== 'muted' && !offline
  const large = ends === null ? (shownAim ?? part.current) : part.current
  const now = ends === null && shownAim !== null ? part.current : null
  const ink = offline || held.has(TARGET_ID) ? colors.foregroundMuted : colors.foreground
  const line = (id: string, label: string, value: number, bounds: Scale, onStep: (next: number) => void): React.JSX.Element => {
    const at = { ...bounds, value }
    return <StepLine id={id} label={label} text={degrees(value)} down={stepFrom(at, -1)} up={stepFrom(at, 1)} busy={commands.runningId === (band === null ? TARGET_ID : BAND_ID)} disabled={!movable} onStep={onStep} />
  }
  return (
    <PageCard testID="device-page-climate">
      <ClimateDial
        // The steps under it say the same to a screen reader.
        label={null}
        valueText={degrees(large)}
        range={scale}
        current={part.current}
        target={aim}
        band={band}
        activity={!coloured ? 'off' : part.dial === 'ring' ? 'ring' : part.works ? 'works' : 'waits'}
        color={paint}
        movable={movable}
        onPreview={setMoved}
        onCommit={commit}
        testID="device-page-dial"
      >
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
      </ClimateDial>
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

const styles = StyleSheet.create({
  large: { fontSize: TYPOGRAPHY.size.xxl, fontWeight: TYPOGRAPHY.weight.bold },
  small: { fontSize: TYPOGRAPHY.size.sm },
  humidity: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
})
