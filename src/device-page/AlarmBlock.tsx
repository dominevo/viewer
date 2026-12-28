/**
 * The modes of an alarm panel (planning#1422): Disarmed and every mode it declares, the current one marked and not taken
 * again. Disarming is asked for; a panel that wants a code, or does not say, asks for it, for arming too.
 *
 * The code lives in this block's state alone, from the first digit to the press: it is dropped when it is sent, when the
 * person gives up, when the page or the app leaves the screen, and it goes nowhere but into the command.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState, StyleSheet, Text, TextInput, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { HeroAction } from '@dominevo/types'

import { AlarmNotes } from '../components/camera/accessory-controls/AlarmNotes.js'
import { useAlarmCommands } from '../components/camera/accessory-controls/use-alarm-commands.js'
import { Button } from '../components/ui/Button.js'
import type { DeviceTone } from '../hero/device-tone.js'
import { heroText, type HeroLocale } from '../hero/hero-view.js'
import { AlarmArmModeSchema } from '../data/nc-alarm.js'
import { useTheme } from '../theme/theme-provider.js'
import { CONTROL, RADIUS, SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { DISARM_ID, inTransition, type AlarmPart } from './alarm-part.js'
import { ActionButtons } from './PageButtons.js'
import type { PageCommands } from './use-page-commands.js'

/** Why a press or a link sent nothing. */
type Unsent = 'notReady' | 'offline'
const UNSENT_KEYS: Readonly<Record<Unsent, string>> = { notReady: 'v2.devicePage.alarm.notReady', offline: 'v2.devicePage.alarm.offline' }

export interface AlarmBlockProps {
  readonly deviceId: number
  readonly alarm: AlarmPart
  readonly locale: HeroLocale
  readonly commands: PageCommands
  readonly tone: DeviceTone
  readonly offline: boolean
  /** On screen: only then a code is held. */
  readonly active: boolean
  /** Grows by one each time a link asks to disarm. */
  readonly disarmAsked: number
}

export function AlarmBlock({ deviceId, alarm, locale, commands, tone, offline, active, disarmAsked }: AlarmBlockProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const panel = useAlarmCommands(deviceId, !offline, commands.refresh)
  const [asking, setAsking] = useState<HeroAction | null>(null)
  const [unsent, setUnsent] = useState<Unsent | null>(null)
  const moving = inTransition(alarm)
  const current = alarm.modes.find((mode) => mode.current)?.action.id ?? null

  const close = useCallback(() => {
    setAsking(null)
    setUnsent(null)
  }, [])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- leaving the screen drops the code, not only hides it
    if (!active) close()
    const leaving = AppState.addEventListener('change', (state) => (state === 'active' ? undefined : close()))
    return () => leaving.remove()
  }, [active, close])

  // What is held when the answer comes, not when the question was put.
  const heldNow = useRef<ReadonlySet<string>>(new Set())
  const command = (action: HeroAction, code: string | null): boolean => {
    if (action.id === DISARM_ID) return panel.disarm(code)
    const mode = AlarmArmModeSchema.safeParse(action.call.args['mode'])
    return mode.success && panel.arm(mode.data, code)
  }
  /** What could not go stays asked, with its code, and says so. */
  const send = (action: HeroAction, code: string | null): void => (command(action, code) ? close() : setUnsent('notReady'))
  const choose = async (action: HeroAction): Promise<void> => {
    setUnsent(null)
    if (alarm.codeRequired !== false) return setAsking(action)
    const label = heroText(action.label, locale)
    if (!(await commands.allow(label, action.call, action.id))) return
    if (heldNow.current.has(action.id)) return commands.tellChanged(label, action.call)
    send(action, null)
  }

  const disarm = alarm.modes.find((mode) => mode.action.id === DISARM_ID && !mode.current)?.action ?? null
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a link opens the question or the code entry
    if (disarmAsked > 0 && offline) setUnsent('offline')
    else if (disarmAsked > 0 && disarm !== null) void choose(disarm)
    // A link is one question: what the panel does afterwards never asks it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disarmAsked])

  const actions = alarm.modes.map(({ action, label, current: chosen }): HeroAction => ({ ...action, label, emphasis: chosen ? 'primary' : 'normal' }))
  // Until it is known which way an arm goes, none is sent; disarming never waits for that.
  const armable = panel.model.armPath !== null
  // Disarming waits for its own answer only: an exit delay can be stopped, and a panel that reads armed on either side can be
  // disarmed.
  const { armed } = panel.model
  const held = useMemo(() => {
    const isHeld = (id: string): boolean =>
      id === DISARM_ID ? panel.disarmBusy || (id === current && !moving && !armed) : moving || panel.busy || id === current || !armable
    return new Set(alarm.modes.map((mode) => mode.action.id).filter(isHeld))
  }, [alarm.modes, armable, armed, current, moving, panel.busy, panel.disarmBusy])
  useEffect(() => {
    heldNow.current = held
  }, [held])
  const byId = (id: string): HeroAction | null => alarm.modes.find((mode) => mode.action.id === id)?.action ?? null
  // The buttons are the page's; what a press does is decided here.
  const presses: PageCommands = {
    ...commands,
    runningId: null,
    failed: null,
    run: async (id) => {
      const action = byId(id)
      if (action !== null) await choose(action)
    },
  }
  return (
    <View style={styles.block} testID="device-page-alarm">
      {asking === null ? (
        <ActionButtons actions={actions} locale={locale} commands={presses} tone={tone} offline={offline} held={held} />
      ) : (
        <CodeEntry
          key={asking.id}
          submitLabel={heroText(asking.label, locale)}
          onCancel={close}
          onSubmit={(code) => send(asking, code)}
        />
      )}
      {unsent === null || (unsent === 'offline' && !offline) ? null : (
        <Text accessibilityRole="alert" testID="device-page-alarm-notice" style={[styles.label, { color: colors.warning }]}>
          {t(UNSENT_KEYS[unsent])}
        </Text>
      )}
      <AlarmNotes
        wide
        panel={panel}
        online={!offline}
        onArmAnyway={(label, refusalId) => void commands.allow(label, { cap: 'alarm-panel', method: 'armAnyway' }).then((sure) => (sure ? panel.armAnyway(refusalId) : undefined))}
      />
    </View>
  )
}

function CodeEntry({ submitLabel, onSubmit, onCancel }: { readonly submitLabel: string; readonly onSubmit: (code: string) => void; readonly onCancel: () => void }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [code, setCode] = useState('')
  const submit = (): void => {
    if (code !== '') onSubmit(code)
  }
  const label = t('v2.devicePage.alarm.code')
  return (
    <View style={styles.entry}>
      <Text style={[styles.label, { color: colors.foregroundMuted }]}>{label}</Text>
      <TextInput
        value={code}
        onChangeText={setCode}
        onSubmitEditing={submit}
        secureTextEntry
        autoFocus
        autoCorrect={false}
        autoCapitalize="none"
        autoComplete="off"
        textContentType="none"
        importantForAutofill="no"
        keyboardType="number-pad"
        accessibilityLabel={label}
        testID="device-page-alarm-code"
        style={[styles.field, { backgroundColor: colors.surfaceHover, color: colors.foreground }]}
      />
      <View style={styles.line}>
        <Button grow size="xl" kind="neutral" label={t('v2.common.cancel')} onPress={onCancel} testID="device-page-alarm-cancel" />
        <Button grow size="xl" kind="primary" label={submitLabel} disabled={code === ''} onPress={submit} testID="device-page-alarm-submit" />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  block: { gap: SPACING.lg },
  entry: { gap: SPACING.md },
  label: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.regular },
  field: { minHeight: CONTROL.lg, borderRadius: RADIUS.xl, paddingHorizontal: SPACING.xl, fontSize: TYPOGRAPHY.size.xl, fontWeight: TYPOGRAPHY.weight.bold, letterSpacing: SPACING.sm },
  line: { flexDirection: 'row', gap: SPACING.md },
})
