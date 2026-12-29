/**
 * OpensOnFields — "Opens on": what an opened notification shows first (planning#1715), on an event
 * rule and on a timelapse. A choice that is not possible stays in the list, disabled, with its reason
 * in place of its line; a saved one that stopped being possible stays saved, and the line under the row
 * says why it is not honoured.
 */
import React from 'react'
import { useTranslation } from 'react-i18next'

import { Section } from '../../../components/ui/Section.js'
import { SelectRow, type SelectOption } from '../../../components/ui/SelectRow.js'
import type { OpensOnBlocks, OpensOnReason } from '../../../components/notifications/opens-on-model.js'
import { NcOpensOnSchema, type NcOpensOn } from '../../../data/notification-center.js'
import { Hint } from './sections/SectionHint.js'

/** The first attachment is the ABSENCE of a choice: this word is the list's own, never saved. */
const FIRST = 'first'
type Choice = NcOpensOn | typeof FIRST

const CHOICE_KEYS: Readonly<Record<Choice, { readonly label: string; readonly line: string }>> = {
  first: { label: 'v2.nc.rules.editor.opensOn.first', line: 'v2.nc.rules.editor.opensOn.firstLine' },
  live: { label: 'v2.nc.rules.editor.opensOn.live', line: 'v2.nc.rules.editor.opensOn.liveLine' },
  clip: { label: 'v2.nc.rules.editor.opensOn.clip', line: 'v2.nc.rules.editor.opensOn.clipLine' },
  debug: { label: 'v2.nc.rules.editor.opensOn.debug', line: 'v2.nc.rules.editor.opensOn.debugLine' },
}

const REASON_KEYS: Readonly<Record<OpensOnReason, string>> = {
  liveNone: 'v2.nc.rules.editor.opensOn.reason.liveNone',
  clipOff: 'v2.nc.rules.editor.opensOn.reason.clipOff',
  clipNever: 'v2.nc.rules.editor.opensOn.reason.clipNever',
  debugRule: 'v2.nc.rules.editor.opensOn.reason.debugRule',
  debugNothing: 'v2.nc.rules.editor.opensOn.reason.debugNothing',
}

export interface OpensOnFieldsProps {
  readonly value: NcOpensOn | undefined
  readonly blocks: OpensOnBlocks
  /** `undefined` = the first attachment: no choice is stored. */
  readonly onChange: (next: NcOpensOn | undefined) => void
  /** The heading over the row; absent where the row sits under another one. */
  readonly title?: string
}

export function OpensOnFields({ value, blocks, onChange, title }: OpensOnFieldsProps) {
  const { t } = useTranslation()
  const option = (choice: Choice): SelectOption<Choice> => {
    const reason = choice === FIRST ? undefined : blocks[choice]
    return {
      value: choice,
      label: t(CHOICE_KEYS[choice].label),
      detail: t(reason === undefined ? CHOICE_KEYS[choice].line : REASON_KEYS[reason]),
      disabled: reason !== undefined,
    }
  }
  const lost = value === undefined ? undefined : blocks[value]
  return (
    <Section title={title}>
      <SelectRow<Choice>
        label={t('v2.nc.rules.editor.opensOn.label')}
        options={[option(FIRST), ...NcOpensOnSchema.options.map(option)]}
        value={value ?? FIRST}
        onChange={(next) => onChange(next === FIRST ? undefined : next)}
        last
      />
      {lost === undefined ? (
        <Hint text={t('v2.nc.rules.editor.opensOn.help')} last />
      ) : (
        <Hint
          text={t('v2.nc.rules.editor.opensOn.warning', { reason: t(REASON_KEYS[lost]) })}
          tone="warning"
          last
        />
      )}
    </Section>
  )
}
