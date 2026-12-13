import React, { memo, useMemo } from 'react'
import { ScrollView, StyleSheet } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Activity, Heart, ListFilter, ListOrdered, SlidersHorizontal, X } from '../../lib/icons.js'
import { SPACING } from '../../theme/tokens.js'
import { FilterChip } from '../ui/FilterChip.js'
import { Selector, type SelectorIconRenderer } from '../ui/selector/index.js'
import type { AreaFacet } from './camera-areas.js'
import { type LocationBucket } from './camera-locations.js'
import { CatalogIcon } from '../CatalogIcon.js'
import {
  FAVOURITES_ICON_ID,
  bucketToValue,
  locationFacetActive,
  locationFacetGroups,
  locationFacetValue,
  valueToBucket,
} from './location-facet.js'

/**
 * The location facet that sits BETWEEN the reel and the camera list: one chip
 * that opens the shared selector (a sheet on a phone, a card on the chip at
 * regular width — `./ui/selector`, planning#1093), and the Motion order chip.
 *
 * The selector is a single choice: Favourites, All, the site zones, then every
 * location the cameras actually have — the number of locations is the
 * operator's, not ours, so they scroll in the list instead of pushing the
 * camera list off the screen. "All" is the resting state and one row away from
 * anywhere. Rows keep the icon the operator chose for a zone or location.
 */
export interface CameraLocationBarProps {
  readonly bucket: LocationBucket
  readonly onSelect: (bucket: LocationBucket) => void
  /** How many cameras are starred — the Favourites row shows it, because an
   *  empty shortlist is worth knowing BEFORE pressing into an empty list. */
  readonly favouriteCount: number
  /** The hub's area rows; `null` until the tree answers (Favourites and All only). */
  readonly areas?: AreaFacet | null
  /** The Motion ORDER toggle. Independent of the bucket: it orders whatever
   *  the selected row shows, so pressing it never clears the selection. */
  readonly motionOrder: boolean
  readonly onToggleMotionOrder: () => void
  /** The reel filter chip: opens the reel filter sheet; `active` while the reel is narrowed. */
  readonly reelFilterActive: boolean
  readonly onOpenReelFilter: () => void
  /** The list's two tools, the LAST chips of the bar: Appearance and Edit list. */
  readonly onAppearance: () => void
  readonly onEditList?: () => void
  /** Reset, first in the bar, only while something is off its default. */
  readonly showReset: boolean
  readonly onReset: () => void
}

const ICON_SIZE = 16

export const CameraLocationBar = memo(function CameraLocationBar({
  bucket,
  onSelect,
  favouriteCount,
  areas = null,
  motionOrder,
  onToggleMotionOrder,
  reelFilterActive,
  onOpenReelFilter,
  onAppearance,
  onEditList,
  showReset,
  onReset,
}: CameraLocationBarProps) {
  const { t } = useTranslation()

  const groups = useMemo(
    () =>
      locationFacetGroups({
        favouriteCount,
        areas,
        labels: {
          all: t('v2.events.all', 'All'),
          favourites: t('v2.cameras.favourites', 'Favourites'),
          noArea: t('v2.cameras.locationNoArea', 'No area'),
        },
      }),
    [areas, favouriteCount, t],
  )
  const renderIcon: SelectorIconRenderer = (iconId, color) =>
    iconId === FAVOURITES_ICON_ID ? (
      <Heart size={ICON_SIZE} color={color} />
    ) : (
      <CatalogIcon iconKey={iconId} size={ICON_SIZE} color={color} />
    )

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      // The bar is CHROME: it takes the height of its chips and no more.
      // Without `flexGrow: 0` a horizontal ScrollView is a flex item like any
      // other and swallows the free space its column parent has left, and the
      // chips — which carry no height of their own — then stretch to fill it.
      // Shipped that way for one release: pills the height of half the screen.
      style={styles.bar}
      contentContainerStyle={styles.row}
      accessibilityLabel={t('v2.cameras.locationFilter', 'Filter by area')}
    >
      {/* FIRST, so it never moves under the thumb: the same chip as the Library's
          Reset (`LibraryFilterBar`), icon and word. */}
      {showReset ? (
        <FilterChip label={t('common.reset')} icon={X} active={false} onPress={onReset} />
      ) : null}
      <Selector
        kind="single"
        label={t('v2.cameras.locationFacet', 'Area')}
        groups={groups}
        value={bucketToValue(bucket)}
        onChange={(value) => { onSelect(valueToBucket(value)) }}
        triggerValue={locationFacetValue(groups, bucket)}
        active={locationFacetActive(bucket)}
        renderOptionIcon={renderIcon}
        minWidth={240}
        estimatedHeight={360}
        testID="cameras-location-facet"
      />
      {/* An ORDER, not a bucket: toggles on and off by itself and leaves the
          selected zone / location alone — a tool beside the facet, never in it. */}
      <FilterChip
        label={t('v2.cameras.motionOrder', 'Motion')}
        icon={Activity}
        active={motionOrder}
        onPress={onToggleMotionOrder}
      />
      <FilterChip
        label={t('v2.cameras.reelFilter', 'Recent events')}
        icon={ListFilter}
        active={reelFilterActive}
        onPress={onOpenReelFilter}
      />
      {/* Tools, not facets: the last items of the same scrolling row. Edit list acts on the live
          camera list, so it is offered only while connected (the caller passes `onEditList` then). */}
      <FilterChip
        label={t('v2.cameras.appearance')}
        icon={SlidersHorizontal}
        active={false}
        onPress={onAppearance}
      />
      {onEditList !== undefined ? (
        <FilterChip
          label={t('v2.cameras.editList')}
          icon={ListOrdered}
          active={false}
          onPress={onEditList}
        />
      ) : null}
    </ScrollView>
  )
})

const styles = StyleSheet.create({
  bar: { flexGrow: 0, flexShrink: 0 },
  row: {
    paddingHorizontal: SPACING.md,
    paddingBottom: SPACING.sm,
    gap: SPACING.xs,
    // The second half of the same fix: a content container defaults to
    // `stretch`, so even a bar of the right height would hand every chip that
    // whole height. Centred, each chip is as tall as its own text.
    alignItems: 'center',
  },
})
