/**
 * The buttons of a device page: its power, its timer and its actions, equal in width on one line and wrapping when there
 * are more than three. A power that is not known offers both commands and marks neither.
 */
import React, { useEffect, useRef, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { HeroAction } from '@dominevo/types'

import { CatalogIcon } from '../components/CatalogIcon.js'
import { useTimedRunController } from '../components/camera/accessory-controls/TimedRunControl.js'
import { ActionSheet } from '../components/ui/ActionSheet.js'
import { Button } from '../components/ui/Button.js'
import { formatRemaining, remainingSeconds } from '../data/timed-run.js'
import { useNow } from '../data/use-timed-run.js'
import { tilePaint } from '../device-levels/row-paint.js'
import type { DeviceTone } from '../hero/device-tone.js'
import { heroText, type HeroLocale } from '../hero/hero-view.js'
import { Power, RotateCcw, Square, Timer } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { ICON, SPACING, TABULAR, TYPOGRAPHY } from '../theme/tokens.js'
import { CommandFailure } from './CommandFailure.js'
import type { CommandedCall } from './command-safety.js'
import type { PowerButton } from './page-model.js'
import type { PageCommands } from './use-page-commands.js'

interface SharedProps {
  readonly locale: HeroLocale
  readonly commands: PageCommands
  readonly tone: DeviceTone
  readonly offline: boolean
}

/** A lit button wears the device's tone; a tone without a fill of its own (muted) keeps the accent. */
function useTonePaint(tone: DeviceTone): { readonly fill: string; readonly ink: string } {
  const { colors } = useTheme()
  const paint = tilePaint({ tone: tone === 'muted' ? 'primary' : tone, lit: true, offline: false }, colors)
  return { fill: paint.background, ink: paint.foreground }
}

export function PowerButtons({ power, timerDeviceId, timerUntil, locale, commands, tone, offline }: SharedProps & {
  readonly power: PowerButton | null
  /** The device whose timed run is offered beside the power; `null` = none. */
  readonly timerDeviceId: number | null
  /** When a run ends that this person may not touch; `null` = none. */
  readonly timerUntil: number | null
}): React.JSX.Element | null {
  const { t } = useTranslation()
  const paint = useTonePaint(tone)
  const [choosing, setChoosing] = useState(false)
  if (power === null && timerDeviceId === null) return timerUntil === null ? null : <TimeLeft until={timerUntil} />
  const button = (action: HeroAction, lit: boolean): React.JSX.Element => (
    <Button
      key={action.id}
      grow
      size="xl"
      kind="neutral"
      paint={lit ? paint : undefined}
      icon={(ink) => <Power size={ICON.lg} color={ink} />}
      label={heroText(action.label, locale)}
      disabled={offline || (commands.runningId !== null && commands.runningId !== action.id)}
      busy={commands.runningId === action.id}
      onPress={() => (power !== null && action === power.turnOn && power.starts.length > 0 ? setChoosing(true) : void commands.run(action.id, action))}
      testID={`device-page-${action.id}`}
    />
  )
  const shown = power === null ? [] : power.on === null ? [power.turnOn, power.turnOff] : [power.on ? power.turnOff : power.turnOn]
  return (
    <View style={styles.block}>
      <View style={styles.line}>
        {shown.map((action) => button(action, power?.solid === true))}
        {timerDeviceId === null ? null : <TimerButton deviceId={timerDeviceId} online={!offline} commands={commands} ownLine={shown.length > 1} />}
      </View>
      {timerUntil === null ? null : <TimeLeft until={timerUntil} />}
      {power === null || power.starts.length === 0 ? null : (
        <ActionSheet
          visible={choosing}
          title={t('v2.devicePage.climate.startIn')}
          onClose={() => setChoosing(false)}
          testID="device-page-start"
          // Sent as the button that was pressed: it is that one that runs, fails and is held.
          actions={power.starts.map((start) => ({ id: start.id, label: heroText(start.label, locale), onPress: () => void commands.run(power.turnOn.id, { ...start, id: power.turnOn.id }) }))}
        />
      )}
      {shown.map((action) => (
        <CommandFailure key={action.id} id={action.id} commands={commands} />
      ))}
    </View>
  )
}

/** The time left of a run, for a person who may only look. */
function TimeLeft({ until }: { readonly until: number }): React.JSX.Element | null {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const left = remainingSeconds(until, useNow(true))
  if (left === null || left <= 0) return null
  return (
    <Text style={[styles.left, TABULAR, { color: colors.foreground }]} testID="device-page-timer-left">
      {t('v2.devicePage.timerLeft', { time: formatRemaining(left) })}
    </Text>
  )
}

/**
 * The device's one-tap timed run; while it runs, the time left with stop and start-again. Its length is not edited here:
 * that is the operator's decision, not an omission (planning#1422).
 */
function TimerButton({ deviceId, online, commands, ownLine }: {
  readonly deviceId: number
  readonly online: boolean
  readonly commands: PageCommands
  /** Beside two power buttons its words do not fit a phone. */
  readonly ownLine: boolean
}): React.JSX.Element | null {
  const { t } = useTranslation()
  const { colors } = useTheme()
  // What the timer is when the answer comes, not when the question was put; a timer that is gone neither runs nor can be run.
  const offered = useRef({ run: false, stop: false })
  const mayDo = async (what: 'run' | 'stop', label: string, call: CommandedCall): Promise<boolean> => {
    if (!(await commands.allow(label, call))) return false
    if (!offered.current[what]) commands.tellChanged(label, call)
    return offered.current[what]
  }
  const { quickRun, left, busy, start, stop, restart } = useTimedRunController(deviceId, online, (label, call) => mayDo('run', label, call))
  const canRun = quickRun !== null
  const running = left !== null
  useEffect(() => {
    offered.current = { run: canRun, stop: running }
    return () => {
      offered.current = { run: false, stop: false }
    }
  }, [canRun, running])
  if (quickRun === null) return null
  const stopLabel = t('v2.accessories.timedRun.stop')
  const stopped = (): void => void mayDo('stop', stopLabel, { cap: 'timed-run', method: 'cancel' }).then((sure) => (sure ? stop() : undefined))
  const runLabel = t('v2.accessories.timedRun.quickRun', { duration: quickRun.duration, unit: t(`v2.accessories.timedRun.unit.${quickRun.unit}`) })
  if (left === null) {
    const button = (
      <Button
        grow
        size="xl"
        kind="neutral"
        icon={(ink) => <Timer size={ICON.lg} color={ink} />}
        label={runLabel}
        disabled={busy}
        onPress={() => void start()}
        testID="device-page-timer"
      />
    )
    return ownLine ? <View style={styles.ownLine}>{button}</View> : button
  }
  return (
    <View style={styles.armed} testID="device-page-timer-armed">
      <Text style={[styles.left, TABULAR, { color: colors.foreground }]} accessibilityLabel={t('v2.devicePage.timerLeft', { time: formatRemaining(left) })}>
        {formatRemaining(left)}
      </Text>
      <Button size="xl" kind="neutral" icon={(ink) => <Square size={ICON.lg} color={ink} />} label={stopLabel} grow disabled={busy} onPress={stopped} testID="device-page-timer-stop" />
      <Button size="xl" kind="neutral" icon={(ink) => <RotateCcw size={ICON.lg} color={ink} />} label={t('v2.accessories.timedRun.restart')} grow disabled={busy} onPress={() => void restart()} testID="device-page-timer-restart" />
    </View>
  )
}

/** Three on a line only while their words fit a phone; longer words go two by two. */
const LINE_WORDS_MAX = 9
/** Up to this many letters a label fits half a phone's line beside its icon; a longer one asks for the room it needs. */
const HALF_WORDS_MAX = 14

export function ActionButtons({ actions, locale, commands, tone, offline, held }: SharedProps & { readonly actions: readonly HeroAction[]; readonly held: ReadonlySet<string> }): React.JSX.Element {
  const paint = useTonePaint(tone)
  const pairs = actions.length > 3 || (actions.length === 3 && actions.some((a) => heroText(a.label, locale).length > LINE_WORDS_MAX))
  const long = (action: HeroAction): boolean => heroText(action.label, locale).length > HALF_WORDS_MAX
  const share = actions.some(long) ? styles.beside : styles.share
  return (
    <View style={styles.block}>
      <View style={styles.line}>
        {actions.map((action) => (
          <View key={action.id} style={pairs ? styles.half : long(action) ? styles.wide : share}>
            <Button
              size="xl"
              kind="neutral"
              paint={action.emphasis === 'primary' ? paint : undefined}
              icon={(ink) => <CatalogIcon iconKey={action.icon} size={ICON.lg} color={ink} />}
              label={heroText(action.label, locale)}
              disabled={offline || held.has(action.id) || (commands.runningId !== null && commands.runningId !== action.id)}
              busy={commands.runningId === action.id}
              onPress={() => void commands.run(action.id, action)}
              testID={`device-page-${action.id}`}
            />
          </View>
        ))}
      </View>
      {actions.map((action) => (
        <CommandFailure key={action.id} id={action.id} commands={commands} />
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  block: { gap: SPACING.md },
  line: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md },
  share: { flexGrow: 1, flexBasis: 0, minWidth: 96 },
  wide: { flexGrow: 1, flexBasis: 200 },
  beside: { flexGrow: 1, flexBasis: 120 },
  half: { flexGrow: 1, flexBasis: '40%' },
  ownLine: { flexBasis: '100%', flexDirection: 'row' },
  armed: { flexBasis: '100%', flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  left: { minWidth: 72, fontSize: TYPOGRAPHY.size.xl, fontWeight: TYPOGRAPHY.weight.bold },
})
