/** Where the track is, as a bar that is dragged to another place (planning#1422). It moves on every second while it plays. */
import React, { useEffect, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Slider } from '../components/ui/Slider.js'
import { formatRemaining } from '../data/timed-run.js'
import { tilePaint } from '../device-levels/row-paint.js'
import type { DeviceTone } from '../hero/device-tone.js'
import { heroText, type HeroLocale } from '../hero/hero-view.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING, TABULAR, TYPOGRAPHY } from '../theme/tokens.js'
import { CommandFailure } from './CommandFailure.js'
import { positionNow } from './media-part.js'
import type { SeekView } from './page-model.js'
import type { PageCommands } from './use-page-commands.js'

const SECOND = 1000
const clock = (ms: number): string => formatRemaining(ms / SECOND)

function useSecond(ticks: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!ticks) return undefined
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), SECOND)
    return () => clearInterval(id)
  }, [ticks])
  return now
}

export function SeekBlock({ seek, locale, commands, tone, offline }: {
  readonly seek: SeekView
  readonly locale: HeroLocale
  readonly commands: PageCommands
  readonly tone: DeviceTone
  readonly offline: boolean
}): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { control, movable, playingSince } = seek
  const now = useSecond(playingSince !== null && !offline)
  const [preview, setPreview] = useState<number | null>(null)
  const at = preview ?? positionNow({ position: control.value ?? 0, duration: control.max, playingSince: offline ? null : playingSince }, now)
  const label = heroText(control.label, locale)
  const fill = tilePaint({ tone: tone === 'muted' ? 'primary' : tone, lit: true, offline: false }, colors).background
  return (
    <View style={styles.block} testID="device-page-seek">
      <Slider
        label={label}
        valueText={t('v2.devicePage.media.positionOf', { at: clock(at), of: clock(control.max) })}
        value={at}
        min={control.min}
        max={control.max}
        step={control.step}
        onPreview={setPreview}
        onCommit={(value) => void commands.set(control, value)}
        disabled={!movable || offline || commands.runningId !== null}
        fill={fill}
        testID={`device-page-${control.id}`}
      />
      <View style={styles.clocks}>
        <Text style={[styles.clock, TABULAR, { color: colors.foregroundMuted }]} testID="device-page-seek-at">{clock(at)}</Text>
        <Text style={[styles.clock, TABULAR, { color: colors.foregroundMuted }]}>{clock(control.max)}</Text>
      </View>
      <CommandFailure id={control.id} commands={commands} />
    </View>
  )
}

const styles = StyleSheet.create({
  block: { gap: SPACING.sm },
  clocks: { flexDirection: 'row', justifyContent: 'space-between' },
  clock: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.regular },
})
