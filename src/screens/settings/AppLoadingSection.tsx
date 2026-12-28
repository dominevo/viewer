/** Settings → Diagnostics → App loading: what the last opening of each hub app cost on this phone (planning#909). */
import type { TFunction } from 'i18next'
import React from 'react'
import { useTranslation } from 'react-i18next'

import { useCameraPageMeasures, type CameraPageMeasure, type CameraPageOpening } from '../../camera-proof/camera-page-measures.js'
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
  const { builtIn, file } = useCameraPageMeasures((s) => s.pages)
  const pages = [...(builtIn === undefined ? [] : [{ id: 'built-in', label: t('v2.settings.cameraPageBuiltIn'), measure: builtIn }]), ...(file === undefined ? [] : [{ id: 'file', label: t('v2.settings.cameraPageFile'), measure: file }])]
  if (measures.length + pages.length === 0) return null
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
            last={index === measures.length + pages.length - 1}
          />
        )
      })}
      {pages.map(({ id, label, measure }, index) => (
        <Row key={id} testID={`app-loading-camera-proof-${id}`} label={label} description={pageText(t, measure)} last={index === pages.length - 1} />
      ))}
    </Section>
  )
}

/** One line for the file, one per opening: the first of this run and the latest, when they are not the same. */
function pageText(t: TFunction, { first, latest }: CameraPageMeasure): string {
  const live = ({ liveMs }: CameraPageOpening): string => (liveMs === null ? t('v2.settings.cameraPageNoLive') : t('v2.settings.cameraPageLive', { ms: liveMs }))
  return [
    ...(first.bytes === null ? [] : [t('v2.settings.cameraPageFileCost', { size: formatBytes(first.bytes), read: first.readMs, evaluation: first.evalMs })]),
    t('v2.settings.cameraPageFirst', { first: first.firstRenderMs, live: live(first) }),
    ...(latest === first ? [] : [t('v2.settings.cameraPageLatest', { first: latest.firstRenderMs, live: live(latest) })]),
  ].join('\n')
}
