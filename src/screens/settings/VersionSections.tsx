/**
 * Settings → About → Hub and Apps (planning#1220): the versions of the server and of every app the
 * hub offers. Presentational: `AboutSection` feeds them. An unknown version says "unknown"; a
 * catalog that has not answered says so, never an empty list (D315).
 */
import React from 'react'
import { useTranslation } from 'react-i18next'

import { orderApps, type AppCatalog } from '../../apps/app-catalog.js'
import { UNKNOWN_VERSION, appShortVersion } from '../../apps/app-versions.js'
import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'

/** `—` (a fact not read, or one an older hub never sends) reads as "unknown", never as a blank. */
export function shown(value: string, t: (key: string) => string): string {
  return value === UNKNOWN_VERSION ? t('v2.versions.unknown') : value
}

export interface HubVersionRowsProps {
  /** The server's name; `null` when no server is selected. */
  readonly name: string | null
  /** The hub's version; `null` when an older hub does not say it. */
  readonly version: string | null
}

export function HubVersionRows({ name, version }: HubVersionRowsProps): React.JSX.Element | null {
  const { t } = useTranslation()
  return (
    <Section title={t('v2.versions.hub')} testID="about-hub">
      {name === null ? null : <Row label={t('v2.versions.hubName')} value={name} />}
      <Row testID="about-hub-version" label={t('v2.versions.version')} value={version ?? t('v2.versions.unknown')} last />
    </Section>
  )
}

export interface AppsVersionRowsProps {
  readonly catalog: AppCatalog
  readonly shellVersion: string | null
  readonly onOpen: (appId: string) => void
}

export function AppsVersionRows({ catalog, shellVersion, onOpen }: AppsVersionRowsProps): React.JSX.Element | null {
  const { t } = useTranslation()
  if (catalog.status !== 'answered') {
    return (
      <Section title={t('v2.versions.apps')} testID="about-apps">
        <Row label={t(catalog.status === 'pending' ? 'v2.apps.loading' : 'v2.apps.unavailable')} last />
      </Section>
    )
  }
  const apps = orderApps(catalog.apps)
  if (apps.length === 0) return null
  return (
    <Section title={t('v2.versions.apps')} testID="about-apps">
      {apps.map((info, index) => (
        <Row
          key={info.app.id}
          testID={`about-app-${info.app.id}`}
          label={t(info.app.label.key, { defaultValue: info.app.label.fallback })}
          value={shown(appShortVersion({ info, shellVersion }), t)}
          onPress={() => onOpen(info.app.id)}
          last={index === apps.length - 1}
        />
      ))}
    </Section>
  )
}
