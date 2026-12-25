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
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { compactRow, COMPACT_GLYPH } from '../../../device-levels/compact-row.js'
import { IconGroup } from '../../../device-levels/IconGroup.js'
import { tilePaint } from '../../../device-levels/row-paint.js'
import { Plug, Power, RotateCw } from '../../../lib/icons.js'
import {
  POWER_STATE_KEYS,
  powerToggleLabelKey,
  usePowerSourceControl,
} from '../../../power-source/use-power-source-control.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../../../theme/tokens.js'

export interface PowerSourceRowProps {
  readonly deviceId: number
}

export function PowerSourceRow({ deviceId }: PowerSourceRowProps): React.JSX.Element | null {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const power = usePowerSourceControl(deviceId, 'camera')
  if (power.presence !== 'present') return null

  const lit = power.state === 'on'
  const paint = tilePaint({ tone: lit ? 'primary' : 'muted', lit, offline: false }, colors)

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
            {t(POWER_STATE_KEYS[power.state])}
          </Text>
        </View>
        <IconGroup
          buttons={[
            {
              key: 'restart',
              icon: RotateCw,
              label: t('v2.powerSource.restart'),
              disabled: power.inert,
              busy: power.busy === 'restart',
              onPress: power.restart,
              testID: 'power-source-restart',
            },
            ...(power.reportsOnly
              ? []
              : [
                  {
                    key: 'toggle',
                    icon: Power,
                    label: t(powerToggleLabelKey(power.toggleAction)),
                    disabled: power.inert || power.toggleAction === null,
                    busy: power.busy === 'toggle',
                    onPress: power.toggle,
                    testID: 'power-source-toggle',
                  },
                ]),
          ]}
        />
      </View>
      {power.unreadable ? (
        <Text style={[styles.note, { color: colors.foregroundMuted }]}>
          {t('v2.powerSource.unreadable')}
        </Text>
      ) : null}
      {power.outcome !== null ? (
        <Text style={[styles.note, { color: power.outcome.failed ? colors.danger : colors.foregroundMuted }]}>
          {power.outcome.text}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { gap: SPACING.sm },
  note: { fontSize: TYPOGRAPHY.size.sm },
})
