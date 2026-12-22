/**
 * Settings -> Widgets -> Devices grids (planning#1431): the user's grid presets, kept on the hub, and the editor one
 * opens or creates. The list tells apart a hub that has not answered yet, one that failed and one that answered
 * "none": only the last says there are no grids.
 */
import React, { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { GRID_PRESETS_MAX } from '@dominevo/types/client'

import { ScreenHeader, type HeaderAction } from '../../components/ScreenHeader.js'
import { EmptyState } from '../../components/ui/EmptyState.js'
import { KitScreenScroll } from '../../components/ui/KitScreenScroll.js'
import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { SkeletonBox } from '../../components/ui/SkeletonBox.js'
import { LayoutGrid, Plus } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SCREEN_GUTTER, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { GridPresetEditor } from './GridPresetEditor.js'
import type { GridPreset } from './grid-preset-types.js'
import { useGridPresets } from './use-grid-presets.js'

type Editing = { readonly preset: GridPreset | null }

export function GridPresetsPage({ onBack }: { readonly onBack: () => void }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const list = useGridPresets()
  const [editing, setEditing] = useState<Editing | null>(null)

  if (editing !== null) return <GridPresetEditor initial={editing.preset} onClose={() => setEditing(null)} />

  const presets = list.isSuccess ? list.data : undefined
  const create = (): void => setEditing({ preset: null })
  const full = presets !== undefined && presets.length >= GRID_PRESETS_MAX
  const actions: readonly HeaderAction[] =
    presets === undefined || full
      ? []
      : [{ id: 'new', icon: Plus, label: t('v2.gridPresets.list.new'), caption: t('v2.gridPresets.list.new'), appearance: 'badge', onPress: create, testID: 'grid-presets-new' }]

  return (
    <>
      <ScreenHeader title={t('v2.gridPresets.list.title')} onBack={onBack} actions={actions} />
      <KitScreenScroll contentContainerStyle={styles.content} testID="grid-presets-page">
        {list.isPending ? (
          <View testID="grid-presets-loading">
            <SkeletonBox style={styles.skeleton} />
          </View>
        ) : list.isError ? (
          <EmptyState
            icon={LayoutGrid}
            tone="danger"
            title={t('v2.gridPresets.list.errorTitle')}
            body={t('v2.gridPresets.list.errorBody')}
            action={{ label: t('v2.gridPresets.list.retry'), onPress: () => void list.refetch(), testID: 'grid-presets-retry' }}
            testID="grid-presets-error"
          />
        ) : presets === undefined ? null : presets.length === 0 ? (
          <EmptyState
            icon={LayoutGrid}
            title={t('v2.gridPresets.list.emptyTitle')}
            body={t('v2.gridPresets.list.emptyBody')}
            action={{ label: t('v2.gridPresets.list.new'), onPress: create, testID: 'grid-presets-empty-new' }}
            testID="grid-presets-empty"
          />
        ) : (
          <>
            <Section testID="grid-presets-list">
              {presets.map((preset, index) => (
                <Row
                  key={preset.id}
                  label={preset.name}
                  description={t('v2.gridPresets.list.summary', {
                    family: t(`v2.gridPresets.family.${preset.family}`),
                    density: t(`v2.gridPresets.density.${preset.density}`),
                    count: preset.cells.length,
                  })}
                  onPress={() => setEditing({ preset })}
                  last={index === presets.length - 1}
                  testID={`grid-preset-${preset.id}`}
                />
              ))}
            </Section>
            {full ? (
              <Text style={[styles.note, { color: colors.foregroundMuted }]} testID="grid-presets-full">
                {t('v2.gridPresets.list.full', { max: GRID_PRESETS_MAX })}
              </Text>
            ) : null}
          </>
        )}
      </KitScreenScroll>
    </>
  )
}

const SKELETON_HEIGHT = 96

const styles = StyleSheet.create({
  skeleton: { height: SKELETON_HEIGHT },
  note: { fontSize: TYPOGRAPHY.size.sm },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING.xl, paddingBottom: SPACING['3xl'], gap: SPACING.xl },
})
