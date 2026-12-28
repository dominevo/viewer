/**
 * PartSections — the devices another one is made of (planning#1422): a section each, in the hub's order, with what the part
 * says of itself. A press opens the part's own detail; it is commanded there, never from here.
 *
 * Whether a part is reached is said by the same answer that counts them; its state words come from one batch of row models.
 */
import React from 'react'
import { useTranslation } from 'react-i18next'

import { CatalogIcon } from '../components/CatalogIcon.js'
import { Row } from '../components/ui/Row.js'
import { Section } from '../components/ui/Section.js'
import { heroLocale, rowModelFor, rowView, toneColor } from '../hero/hero-view.js'
import { useHeroRowModels } from '../hero/use-hero.js'
import { useCanActuate } from '../hooks/use-user-scope.js'
import { useTheme } from '../theme/theme-provider.js'
import { ICON } from '../theme/tokens.js'
import type { ContainerPart } from './kind-schemas.js'
import { DASH, percent } from './kind-view.js'

export function PartSections({ parts, onOpen }: { readonly parts: readonly ContainerPart[]; readonly onOpen: (deviceId: number, name: string) => void }): React.JSX.Element | null {
  const { t, i18n } = useTranslation()
  const { colors } = useTheme()
  const locale = heroLocale(i18n.language)
  const models = useHeroRowModels(parts.map((part) => part.id), useCanActuate()).data?.byId
  if (parts.length === 0) return null
  return (
    <>
      {parts.map(({ id, name, online, battery }) => {
        const model = rowModelFor(models, id)
        const view = model === null ? null : rowView(model, locale)
        // The charge is said at the end of the row.
        const reading = view?.trailing?.icon?.startsWith('battery') === true ? '' : (view?.trailing?.text ?? '')
        const says = [view?.status ?? '', reading].filter((part) => part !== '').join(' · ')
        return (
          <Section key={id} sunken title={name} testID={`device-page-part-${id}`}>
            <Row
              last
              wrap
              tall
              label={online ? says || DASH : t('v2.devicePage.container.offline')}
              value={typeof battery === 'number' ? `${t('v2.devicePage.battery')} ${percent(battery) ?? DASH}` : undefined}
              leading={view === null ? undefined : <CatalogIcon iconKey={view.icon} size={ICON.lg} color={online ? toneColor(view.tone, colors) : colors.foregroundSubtle} />}
              onPress={() => onOpen(id, name)}
              testID={`device-page-open-part-${id}`}
            />
          </Section>
        )
      })}
    </>
  )
}
