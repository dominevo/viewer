/** The "Devices grids" row of Settings -> Widgets (planning#1431): opens the list of the user's grid presets. */
import React from 'react'
import { useTranslation } from 'react-i18next'

import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { LayoutGrid } from '../../lib/icons.js'
import { useGridPresets } from './use-grid-presets.js'

export function GridPresetsSection({ onOpen }: { readonly onOpen: () => void }): React.JSX.Element {
  const { t } = useTranslation()
  const list = useGridPresets()
  // A list the hub has not answered has no count: the row claims none, it never says "0".
  const value = list.data === undefined ? undefined : String(list.data.length)
  return (
    <Section title={t('v2.gridPresets.section')}>
      <Row icon={LayoutGrid} label={t('v2.gridPresets.list.title')} {...(value !== undefined ? { value } : {})} onPress={onOpen} last testID="grid-presets-row" />
    </Section>
  )
}
