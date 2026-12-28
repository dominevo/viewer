/** The groups of readings of a device page, a card each. */
import React from 'react'
import { useTranslation } from 'react-i18next'

import { agoLabel } from '../personal-device/status.js'
import type { KindGroup } from './kind-view.js'
import { PageCard, ValueLine } from './PageCard.js'

export function KindGroups({ groups, now }: { readonly groups: readonly KindGroup[]; readonly now: number }): React.JSX.Element {
  const { i18n } = useTranslation()
  return (
    <>
      {groups.map((group) => (
        <PageCard key={group.key} title={group.title} testID={`device-page-group-${group.key}`}>
          {group.rows.map((row) => (
            <ValueLine key={row.key} label={row.label} value={row.at === null ? row.value : agoLabel(row.at, now, i18n.language)} />
          ))}
        </PageCard>
      ))}
    </>
  )
}
