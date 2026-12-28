/**
 * AlertRuleRow — one rule on the Alerts pages: its name, one line that says what it is, and its switch.
 * Tapping the row opens the rule's editor. A rule this person may not change has no switch (the hub
 * would refuse it): its line says when it is off, and the row opens it to be read.
 */
import React, { useState } from 'react'
import { Text } from 'react-native'
import { useTranslation } from 'react-i18next'

import type { AlarmRelation } from '../../alerts/alerts-model.js'
import { flipFailureText, useFlip } from '../../components/notifications/use-flip.js'
import { useConfirm } from '../../components/ui/confirm.js'
import { Row } from '../../components/ui/Row.js'
import { ToggleRow } from '../../components/ui/ToggleRow.js'
import type { LucideIcon } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { TYPOGRAPHY } from '../../theme/tokens.js'

export interface AlertRuleRowProps {
  readonly id: string
  readonly name: string
  readonly line: string
  readonly icon?: LucideIcon
  readonly enabled: boolean
  /** The hub accepts a change of this rule from this person. */
  readonly editable: boolean
  /** Switching a rule of the alarm off is asked first. */
  readonly alarm?: AlarmRelation
  /** What it watches, as the question says it (`watchedWords`). */
  readonly watched?: string
  /** Drawn as standing still: the person stopped this camera. */
  readonly dimmed?: boolean
  readonly last?: boolean
  readonly onOpen: () => void
  readonly onSetEnabled: (enabled: boolean) => Promise<unknown>
}

const OFF_QUESTION: Readonly<Record<Exclude<AlarmRelation, 'none'>, string>> = {
  triggers: 'v2.alerts.offConfirmTriggers',
  actuates: 'v2.alerts.offConfirmActuates',
  about: 'v2.alerts.offConfirmAbout',
  unknown: 'v2.alerts.offConfirmUnknown',
}

const DIMMED = 0.5

export function AlertRuleRow({ id, name, line, icon, enabled, editable, alarm = 'none', watched, dimmed = false, last = false, onOpen, onSetEnabled }: AlertRuleRowProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const confirm = useConfirm()
  const [failure, setFailure] = useState<string | undefined>(undefined)
  const { asked, flip } = useFlip({
    start: () => setFailure(undefined),
    failure: (error, wanted) => setFailure(flipFailureText(t, error, 'v2.nc.rules.enableFailed', wanted)),
  })

  if (!editable) {
    return <Row label={name} description={line} icon={icon} onPress={onOpen} last={last} wrap testID={`alert-rule-${id}`} />
  }

  const change = async (next: boolean): Promise<void> => {
    if (!next && alarm !== 'none') {
      const agreed = await confirm({
        title: t('v2.alerts.offConfirmTitle', { name }),
        message: t(OFF_QUESTION[alarm], { what: watched ?? name }),
        confirmLabel: t('v2.alerts.offConfirm'),
        destructive: true,
      })
      if (!agreed) return
    }
    flip(next, onSetEnabled)
  }

  return (
    // save-discard: a rule's own switch acts at once, as on its card in the Notifications app; the hub's answer decides where it ends.
    <ToggleRow
      label={name}
      description={line}
      icon={icon}
      value={asked ?? enabled}
      disabled={asked !== undefined}
      opacity={dimmed ? DIMMED : 1}
      onValueChange={(next) => void change(next)}
      haptic="action"
      onPress={onOpen}
      last={last}
      testID={`alert-rule-${id}`}
      switchTestID={`alert-rule-switch-${id}`}
      switchAccessibilityLabel={name}
      detail={
        failure === undefined ? undefined : (
          <Text testID={`alert-rule-error-${id}`} style={{ color: colors.danger, fontSize: TYPOGRAPHY.size.sm }}>
            {failure}
          </Text>
        )
      }
    />
  )
}
