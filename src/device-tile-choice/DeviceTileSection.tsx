/**
 * The Tile section of a device's page (planning#1420): how the device's tile looks now, and the three things an
 * operator may choose for it: the main value, the main control and the other controls. Drawn only for a device the hub
 * offers a choice for; the host decides that from `useTileChoice` and hands the answer in.
 */
import React, { useRef, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { TILE_SECONDARY_MAX, type TileChoiceOptions } from '@dominevo/types/client'

import { useNotice } from '../components/ui/confirm.js'
import { Row } from '../components/ui/Row.js'
import { Section } from '../components/ui/Section.js'
import { SectionLabel } from '../components/ui/SectionLabel.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { patchFor, shownOthers, tileChoiceRows, type RowSummary, type TileChoiceRowId } from './tile-choice-model.js'
import { TileChoiceSheet } from './TileChoiceSheet.js'
import { TilePreview } from './TilePreview.js'
import { useSaveTileChoice, useTilePreview } from './use-tile-choice.js'

const LABEL_KEYS = {
  value: 'v2.deviceTile.value.label',
  control: 'v2.deviceTile.control.label',
  others: 'v2.deviceTile.others.label',
} as const satisfies Record<TileChoiceRowId, string>

const DESCRIPTION_KEYS = {
  value: 'v2.deviceTile.value.description',
  control: 'v2.deviceTile.control.description',
  others: 'v2.deviceTile.others.description',
} as const satisfies Record<TileChoiceRowId, string>

export interface DeviceTileSectionProps {
  readonly deviceId: number
  readonly deviceName: string
  readonly options: TileChoiceOptions
}

export function DeviceTileSection({ deviceId, deviceName, options }: DeviceTileSectionProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const notice = useNotice()
  const tile = useTilePreview(deviceId)
  const { save, saving } = useSaveTileChoice(deviceId)
  const [open, setOpen] = useState<TileChoiceRowId | null>(null)
  // The row whose last pick the hub did not take. A sheet that opens starts clean.
  const [failedRow, setFailedRow] = useState<TileChoiceRowId | null>(null)
  // Counts every sheet opened or closed: a save that finishes closes only the sheet it was started from.
  const sheetTurn = useRef(0)
  const openSheet = (row: TileChoiceRowId): void => {
    sheetTurn.current += 1
    setFailedRow(null)
    setOpen(row)
  }
  const closeSheet = (): void => {
    sheetTurn.current += 1
    setOpen(null)
  }
  const rows = tileChoiceRows(options)
  const summaryText = (summary: RowSummary): string => {
    if (summary.kind === 'automatic') return t('v2.deviceTile.automatic')
    if (summary.kind === 'none') return t('v2.deviceTile.none')
    return summary.names.join(', ')
  }
  // save-discard: the approved mockup applies a pick at once, from the sheet, with no Save bar (planning#1420)
  const pick = (row: TileChoiceRowId, key: string | null): void => {
    const patch = patchFor(options, row, key)
    if (patch === null) {
      if (row !== 'others') closeSheet()
      return
    }
    const turn = sheetTurn.current
    // A failure said about an earlier pick is not about this one.
    if (!saving) setFailedRow(null)
    void save(patch).then((outcome) => {
      // `busy` and `dropped` sent or kept nothing. `unknown` takes the whole section away (the choice is not known),
      // so it is said in a notice, which outlives the section.
      if (outcome === 'unknown') notice({ title: t('v2.deviceTile.title'), message: t('v2.common.loadError') })
      if (outcome === 'refused') setFailedRow(row)
      if (outcome === 'saved' && row !== 'others' && sheetTurn.current === turn) closeSheet()
    })
  }
  const noteStyle = [styles.note, { color: colors.foregroundSubtle }]
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.content} testID="device-tile-section">
      <View style={styles.block}>
        <SectionLabel inset>{t('v2.deviceTile.previewTitle')}</SectionLabel>
        <TilePreview read={tile} name={deviceName} others={shownOthers(options)} />
        <Text style={noteStyle}>{t('v2.deviceTile.previewNote')}</Text>
      </View>
      <View style={styles.block}>
        <Section title={t('v2.deviceTile.title')}>
          {rows.map((row, index) => (
            <Row
              key={row.id}
              label={t(LABEL_KEYS[row.id])}
              description={t(DESCRIPTION_KEYS[row.id], { max: TILE_SECONDARY_MAX })}
              value={summaryText(row.summary)}
              onPress={() => openSheet(row.id)}
              last={index === rows.length - 1}
              testID={`tile-choice-row-${row.id}`}
            />
          ))}
        </Section>
        <Text style={noteStyle}>{t('v2.deviceTile.note')}</Text>
        {failedRow !== null && open === null ? (
          <Text style={[styles.note, { color: colors.danger }]} accessibilityRole="alert" testID="tile-choice-failed">
            {t('v2.deviceTile.saveFailed')}
          </Text>
        ) : null}
      </View>
      <TileChoiceSheet row={open} options={options} saving={saving} failed={failedRow !== null && failedRow === open} onPick={pick} onClose={closeSheet} />
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { paddingTop: SPACING.md, paddingBottom: SPACING['2xl'], gap: SPACING.xl },
  block: { gap: SPACING.md },
  note: { fontSize: TYPOGRAPHY.size.sm, lineHeight: 16, paddingHorizontal: SPACING.sm },
})
