/**
 * PowerSourceRow — the camera's power source in the accessory panel, drawn as
 * a row like the devices' (planning#1542): an icon tile, lit while the power
 * is on, the bare word "Power" with the state under it, and two neutral icon
 * buttons, Restart and Power. The camera's name is the panel's own title.
 *
 * It sits between the devices and the function switches, drawn ONLY when the
 * hub says the camera has a power source linked. Whoever can reach the camera
 * can use it (`powerSource.*` is the intermediate tier, bounded by the same
 * device access as everything else on this panel), so it is not admin-gated.
 *
 * States, each drawn differently:
 *  - not asked yet, or the hub has no such capability, or no source linked:
 *    nothing — none of these is a claim about the camera;
 *  - the read FAILED: a line saying so, buttons inert, the state unknown — an
 *    unanswered read is never drawn as "no power source", and what an earlier
 *    read said does not keep the tile lit;
 *  - linked, switch state unknown: "Unknown", the toggle inert (no direction to
 *    claim) — never "Off";
 *  - linked, the switch ANSWERED it only reports (`switchSettable === false`):
 *    no toggle, Restart stays; not known (`null`, or an older hub) keeps it;
 *  - linked, restarting: "Restarting", both buttons inert (the hub refuses a
 *    second restart).
 *
 * An action shows its progress on its own button and its typed result as a
 * line of text under the row: a refusal (switch offline, restart already
 * running) is read, never thrown. Whatever cuts the power (Power off, Restart)
 * asks first; Power on does not.
 */
import React, { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { compactRow, COMPACT_GLYPH } from '../../../device-levels/compact-row.js'
import { IconGroup } from '../../../device-levels/IconGroup.js'
import { tilePaint } from '../../../device-levels/row-paint.js'
import { commandErrorText } from '../../../lib/command-error-text.js'
import { Plug, Power, RotateCw } from '../../../lib/icons.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../../../theme/tokens.js'
import { hapticAction } from '../../../lib/haptics.js'
import { useConfirm } from '../../ui/confirm.js'
import { usePowerSourceAction, usePowerSourceStatus } from '../../../data/use-power-source.js'
import {
  powerSwitchState,
  type PowerSourceAction,
  type PowerSourceActionResult,
} from '../../../data/power-source.js'

export interface PowerSourceRowProps {
  readonly deviceId: number
}

/** The line under the name. */
const STATE_KEYS = {
  on: 'v2.powerSource.state.on',
  off: 'v2.powerSource.state.off',
  unknown: 'v2.powerSource.state.unknown',
  restarting: 'v2.powerSource.state.restarting',
} as const

/** Reasons the hub names; any other falls back to the hub's own sentence. */
const REFUSAL_KEYS: Readonly<Record<string, string>> = {
  'switch-offline': 'v2.powerSource.refused.switchOffline',
  'switch-unknown': 'v2.powerSource.refused.switchUnknown',
  'switch-missing': 'v2.powerSource.refused.switchMissing',
  'restart-in-progress': 'v2.powerSource.refused.restartInProgress',
  'switch-call-failed': 'v2.powerSource.refused.switchCallFailed',
  'not-settable': 'v2.powerSource.refused.notSettable',
  'no-power-source': 'v2.powerSource.refused.noPowerSource',
}

export function PowerSourceRow({ deviceId }: PowerSourceRowProps): React.JSX.Element | null {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const confirm = useConfirm()
  const status = usePowerSourceStatus(deviceId)
  const action = usePowerSourceAction(deviceId)
  const [outcome, setOutcome] = useState<string | null>(null)
  const [outcomeFailed, setOutcomeFailed] = useState(false)

  if (status.isPending && !status.isError) return null
  if (!status.isError && (status.data === null || status.data === undefined || !status.data.linked)) {
    return null
  }

  const data = status.data ?? null
  const unknown = status.isError || data === null
  const restarting = data !== null && data.restartInProgress
  const inFlight = action.isPending
  const inert = unknown || restarting || inFlight
  /** Only an ANSWERED "reports only" withdraws the toggle; unknown keeps it. */
  const reportsOnly = data !== null && data.switchSettable === false

  const switchState = unknown ? 'unknown' : powerSwitchState(data)
  /** The toggle's direction: from on it powers off, from off it powers on. */
  const toggleAction: PowerSourceAction | null =
    switchState === 'on' ? 'powerOff' : switchState === 'off' ? 'powerOn' : null
  const toggleLabel =
    toggleAction === 'powerOff'
      ? t('v2.powerSource.powerOff')
      : toggleAction === 'powerOn'
        ? t('v2.powerSource.powerOn')
        : t('v2.powerSource.toggleUnknown')
  const shownState = restarting && !unknown ? 'restarting' : switchState
  const paint = tilePaint({ tone: shownState === 'on' ? 'primary' : 'muted', lit: shownState === 'on', offline: false }, colors)

  const describe = (result: PowerSourceActionResult): string => {
    if (result.accepted) return t('v2.powerSource.accepted')
    const key = REFUSAL_KEYS[result.reason]
    return key !== undefined ? t(key) : result.message || t('v2.powerSource.refused.generic')
  }

  const run = (which: PowerSourceAction): void => {
    hapticAction()
    setOutcome(null)
    action.mutate(which, {
      onSuccess: (result) => {
        setOutcomeFailed(!result.accepted)
        setOutcome(describe(result))
      },
      onError: (error) => {
        setOutcomeFailed(true)
        setOutcome(commandErrorText(t, error, t('v2.powerSource.failed')))
      },
    })
  }

  const restart = async (): Promise<void> => {
    const ok = await confirm({
      title: t('v2.powerSource.restartTitle'),
      message: t('v2.powerSource.restartMessage'),
      confirmLabel: t('v2.powerSource.restart'),
      destructive: true,
    })
    if (ok) run('forceRestart')
  }

  const powerOff = async (): Promise<void> => {
    const ok = await confirm({
      title: t('v2.powerSource.powerOffTitle'),
      message: t('v2.powerSource.powerOffMessage'),
      confirmLabel: t('v2.powerSource.powerOff'),
      destructive: true,
    })
    if (ok) run('powerOff')
  }

  const toggle = (): void => {
    if (toggleAction === 'powerOff') void powerOff()
    else if (toggleAction === 'powerOn') run('powerOn')
  }

  const busyToggle = inFlight && action.variables !== 'forceRestart'
  const busyRestart = inFlight && action.variables === 'forceRestart'

  return (
    <View style={styles.row} testID="power-source-row">
      <View style={[compactRow.card, { borderColor: colors.border, backgroundColor: colors.background }]}>
        <View style={[compactRow.tile, { backgroundColor: paint.background }]} testID="power-source-tile">
          <Plug size={COMPACT_GLYPH} color={paint.foreground} />
        </View>
        <View style={compactRow.text}>
          <Text style={[compactRow.name, { color: colors.foreground }]} numberOfLines={1}>
            {t('v2.powerSource.title')}
          </Text>
          <Text
            style={[compactRow.state, { color: colors.foregroundMuted }]}
            numberOfLines={1}
            testID="power-source-state"
          >
            {t(STATE_KEYS[shownState])}
          </Text>
        </View>
        <IconGroup
          buttons={[
            {
              key: 'restart',
              icon: RotateCw,
              label: t('v2.powerSource.restart'),
              disabled: inert,
              busy: busyRestart,
              onPress: () => void restart(),
              testID: 'power-source-restart',
            },
            ...(reportsOnly
              ? []
              : [
                  {
                    key: 'toggle',
                    icon: Power,
                    label: toggleLabel,
                    disabled: inert || toggleAction === null,
                    busy: busyToggle,
                    onPress: toggle,
                    testID: 'power-source-toggle',
                  },
                ]),
          ]}
        />
      </View>
      {unknown ? (
        <Text style={[styles.note, { color: colors.foregroundMuted }]}>
          {t('v2.powerSource.unreadable')}
        </Text>
      ) : null}
      {outcome !== null ? (
        <Text style={[styles.note, { color: outcomeFailed ? colors.danger : colors.foregroundMuted }]}>
          {outcome}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { gap: SPACING.sm },
  note: { fontSize: TYPOGRAPHY.size.sm },
})
