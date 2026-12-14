/**
 * Settings → About → Hub (planning#1220): the version of the server, presentational (`AboutSection`
 * feeds it). An unknown version says "unknown". The apps and their versions are `VersionsList`
 * (planning#1229).
 */
import React from 'react'
import { useTranslation } from 'react-i18next'

import { UNKNOWN_VERSION } from '../../apps/app-versions.js'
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
