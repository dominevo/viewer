/** Settings → Diagnostics → App loading: what the last opening of each hub app cost on this phone (planning#909). */
import React from 'react'
import { useTranslation } from 'react-i18next'

import { findApp } from '../../apps/app-catalog.js'
import { splitPluginVersion } from '../../apps/app-versions.js'
import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { formatBytes } from '../../data/export-format.js'
import { useAppCatalog } from '../../data/use-apps.js'
import { useAppLoadMeasures } from '../../plugins/app-load-measures.js'

/** Nothing until an app was opened since the app started: the values are not kept. A browser records none. */
export function AppLoadingSection(): React.JSX.Element | null {
  const { t } = useTranslation()
  const { catalog } = useAppCatalog()
  const measures = Object.entries(useAppLoadMeasures((s) => s.last))
  if (measures.length === 0) return null
  return (
    <Section title={t('v2.settings.appLoading')} testID="app-loading">
      {measures.map(([appId, measure], index) => {
        const label = findApp(catalog, appId)?.app.label
        const from = t(measure.from === 'cache' ? 'v2.settings.appLoadingFromPhone' : 'v2.settings.appLoadingFromHub')
        return (
          <Row
            key={appId}
            testID={`app-loading-${appId}`}
            label={`${label === undefined ? appId : t(label.key, { defaultValue: label.fallback })}${measure.version === null ? '' : ` ${splitPluginVersion(measure.version).version}`}`}
            value={from}
            description={t('v2.settings.appLoadingValue', { size: formatBytes(measure.bytes), read: measure.readMs, evaluation: measure.evalMs, first: measure.firstRenderMs })}
            last={index === measures.length - 1}
          />
        )
      })}
    </Section>
  )
}
