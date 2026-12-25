/** What the device uses: its power now with the meter's other readings, or what its running meter says. */
import React from 'react'
import { useTranslation } from 'react-i18next'
import type { HeroModel } from '@dominevo/types'

import { heroText, type HeroLocale } from '../hero/hero-view.js'
import { levelText } from './adjust-model.js'
import { sinceText } from './age.js'
import { PageCard, ValueLine } from './PageCard.js'
import { withUnit } from './page-model.js'

export function ConsumptionCard({ consumption, locale, now }: {
  readonly consumption: NonNullable<HeroModel['consumption']>
  readonly locale: HeroLocale
  readonly now: number
}): React.JSX.Element {
  const { t, i18n } = useTranslation()
  const running = consumption.kind === 'running' ? consumption : null
  const word = running === null || running.running === null ? null : t(running.running ? 'v2.devicePage.running' : 'v2.devicePage.notRunning')
  const since = running?.since == null ? null : sinceText({ at: running.since, kind: 'changed' }, now, (key, opts) => t(key, opts))
  return (
    <PageCard title={t('v2.devicePage.consumption')} testID="device-page-consumption">
      {consumption.kind === 'power' ? <ValueLine label={t('v2.devicePage.measure.power')} value={levelText(consumption.watts, 'W', i18n.language)} /> : null}
      {running === null ? null : <ValueLine label={t('v2.devicePage.activity')} value={word === null ? null : since === null ? word : `${word}, ${since}`} />}
      {running === null || running.phase === null ? null : <ValueLine label={t('v2.devicePage.phase')} value={running.phase} />}
      {consumption.detail.map((d, index) => (
        <ValueLine key={index} label={heroText(d.label, locale)} value={typeof d.value === 'number' ? levelText(d.value, d.unit ?? '', i18n.language) : withUnit(d.value, d.unit)} />
      ))}
    </PageCard>
  )
}
