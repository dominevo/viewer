/**
 * AdvancedSection — how often the rule may speak, how it can be silenced, and
 * the gates between a match and a notification:
 *
 *  - the detection source and the zone-crossing direction, where the kind
 *    uses them ({@link AdvancedConditionFields}, operator 2026-10-01);
 *  - the cooldown (`throttle.cooldownSec`; scope and granularity ride along);
 *  - what the opened notification shows first (`opensOn`, planning#1715);
 *  - the snooze BUTTONS the notification carries, and whether anyone may
 *    snooze the rule for everyone;
 *  - the AI confirm gate (`confirm`) — offered where the rule carries a picture
 *    to judge, or where one is already stored so it is never invisible.
 *
 * Burst grouping and wait-for-recognition are gone (D692): both are now the
 * trigger's "Immediate, grouped" choice, in the Rule section.
 *
 * Every rule of every kind has a cooldown, so this sub-screen is never empty.
 */
import React from 'react'
import { View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { ruleKindSpec } from '@dominevo/types/client'
import { Section } from '../../../../components/ui/Section.js'
import { StepperRow } from '../../../../components/ui/StepperRow.js'
import { AdvancedConditionFields } from './AdvancedConditionFields.js'
import {
  NC_COOLDOWN_STEP_SEC,
  NC_COOLDOWN_UI_MAX_SEC,
  isSnoozeExempt,
} from '../../../../components/notifications/rule-field-choices.js'
import { formActionSteps } from '../../../../components/notifications/rule-action-form.js'
import { useAdminVerdict } from '../../../../data/use-me.js'
import { useActionsList } from '../../../../data/use-actions-list.js'
import { SPACING } from '../../../../theme/tokens.js'
import { useDevicesByIds } from '../../../../data/use-devices-by-ids.js'
import { useNcTargetKinds, useNcTargets } from '../../../../data/use-notification-center.js'
import {
  anyDebugTools,
  eventRuleOpensOnBlocks,
  opensOnDeviceIds,
} from '../../../../components/notifications/opens-on-model.js'
import { OpensOnFields } from '../OpensOnFields.js'
import { ConfirmGateFields } from './ConfirmGateFields.js'
import { Hint } from './SectionHint.js'
import { SnoozeButtonsFields } from './SnoozeButtonsFields.js'
import type { RuleSectionProps } from './section-props.js'

const EDITOR = 'v2.nc.rules.editor'

export function AdvancedSection(props: RuleSectionProps) {
  const { draft, patch, kind, rule } = props
  const { t } = useTranslation()
  const form = draft.form
  const offersConfirm = ruleKindSpec(kind).carriesMedia || form.confirm.enabled
  // Action ids resolve through `actions.list` (admin-only). Without that list
  // a step cannot prove it actuates the panel, as on the admin's list.
  const listedActions = useActionsList(useAdminVerdict() === 'admin').data ?? []

  // `data` stays undefined until each query answered: what is not known yet is not called impossible.
  const devices = useDevicesByIds(opensOnDeviceIds(form)).data
  const targets = useNcTargets().data ?? []
  const kinds = useNcTargetKinds().data
  const debugOn = anyDebugTools(form.targetIds, rule?.targetOverrides, targets, kinds)

  return (
    <View style={{ gap: SPACING.xl }}>
      <AdvancedConditionFields {...props} />

      <Section title={t(`${EDITOR}.throttleLabel`)}>
        <StepperRow
          label={t(`${EDITOR}.cooldownLabel`)}
          value={form.cooldownSec}
          min={0}
          max={Math.max(NC_COOLDOWN_UI_MAX_SEC, form.cooldownSec)}
          step={NC_COOLDOWN_STEP_SEC}
          onChange={(next) => patch({ cooldownSec: next })}
        />
        <Hint text={t(`${EDITOR}.cooldownHint`)} last />
      </Section>

      <OpensOnFields
        title={t(`${EDITOR}.opensOn.section`)}
        value={form.opensOn}
        blocks={eventRuleOpensOnBlocks(form, devices, debugOn)}
        onChange={(next) => patch({ opensOn: next })}
      />

      <SnoozeButtonsFields
        snoozeOptions={form.snoozeOptions}
        snoozeAllowGlobal={form.snoozeAllowGlobal}
        exempt={isSnoozeExempt(form.conditions, formActionSteps(form.actions, listedActions))}
        onSnoozeOptions={(next) => patch({ snoozeOptions: next })}
        onSnoozeAllowGlobal={(next) => patch({ snoozeAllowGlobal: next })}
      />

      {offersConfirm ? (
        <ConfirmGateFields confirm={form.confirm} onChange={(next) => patch({ confirm: next })} />
      ) : null}
    </View>
  )
}
