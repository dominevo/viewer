/**
 * GridMenuPanel — the grid's ONE "Overlay" menu, rendered inside the
 * `GridControlBar`'s bottom-anchored popover (the same container the
 * audio/quality pickers use — NOT the top-anchored `FloatingPanel`).
 *
 * ## The single view's overlay set, for every tile
 *
 * A grid draws the ENTIRE overlay set of the single camera stream on every
 * camera tile: the same elements, the same positions, the same placement rules.
 * So this menu is not a list of its own — it is the single view's
 * {@link OverlaySettingsSections} in the `'grid'` context, editing the grid's
 * COPY of the overlay document (`GridOptions.overlay`). One setting applies to
 * every camera in the grid; the elements that are unique per camera (audio
 * level, occupancy, viewers, stream stats) show each tile's own data at the
 * shared position.
 *
 * Which rows a wall offers is `grid/view-options-scope`'s answer
 * (`GRID_ROW_OFFERED`), never a local test. The cluster-card label of the grid
 * timeline sits below the sections, as in the single view's hosting menu.
 *
 * Purely presentational: state + persistence are owned by the screen and
 * driven through callbacks.
 */
import React from 'react'
import { Text, View, StyleSheet } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING } from '../../theme/tokens.js'
import { ClusterLabelRow } from '../camera/HighlightTriggerRows.js'
import { OverlaySettingsSections } from '../camera/theater/TimelineOverlayPanel.js'
import type { GridHighlightSettings } from '../../store/grid-store.js'
import type { OverlayConfig } from '../camera/overlay/overlay-config.js'
import type { OverlayPosition } from '../camera/overlay/overlay-position.js'
import { GROUP_HEADER_KEY } from '../../grid/view-options-scope.js'

export interface GridMenuPanelProps {
  /** This grid's copy of the single view's overlay document. */
  readonly overlay: OverlayConfig
  readonly onChangeOverlay: (next: OverlayConfig) => void
  /** The viewing device's pill: one position for the whole wall. */
  readonly deviceInfo: OverlayPosition
  readonly onChangeDeviceInfo: (next: OverlayPosition) => void
  /** PERSISTED per-grid highlight triggers + patcher (store-backed). */
  readonly highlight: GridHighlightSettings
  readonly onSetHighlight: (patch: Partial<GridHighlightSettings>) => void
}

export function GridMenuPanel({
  overlay,
  onChangeOverlay,
  deviceInfo,
  onChangeDeviceInfo,
  highlight,
  onSetHighlight,
}: GridMenuPanelProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <View style={styles.body}>
      <OverlaySettingsSections
        context="grid"
        config={overlay}
        onChange={onChangeOverlay}
        deviceInfo={deviceInfo}
        onChangeDeviceInfo={onChangeDeviceInfo}
        highlight={highlight}
        onSetHighlight={onSetHighlight}
      />
      <Text style={[styles.sectionLabel, { color: colors.foregroundMuted }]}>
        {t(GROUP_HEADER_KEY.timeline)}
      </Text>
      <ClusterLabelRow
        value={highlight.clusterLabel}
        onChange={(mode) => onSetHighlight({ clusterLabel: mode })}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: SPACING.sm, paddingVertical: SPACING.xs },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '600',
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xs,
  },
})
