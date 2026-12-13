import React, { memo, useMemo } from 'react'
import { ScrollView, StyleSheet } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Activity, Heart } from '../../lib/icons.js'
import { SPACING } from '../../theme/tokens.js'
import { FilterChip } from '../ui/FilterChip.js'
import { Selector, type SelectorIconRenderer } from '../ui/selector/index.js'
import type { AreaFacet } from './camera-areas.js'
import { type LocationBucket } from './camera-locations.js'
import { CatalogIcon } from '../CatalogIcon.js'
import type { DrawableLocationIcon } from './location-icons.js'
import {
  FAVOURITES_ICON_ID,
  bucketToValue,
  locationFacetActive,
  locationFacetGroups,
  locationFacetValue,
  valueToBucket,
  type LocationFacetZone,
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
  readonly locations: readonly string[]
  readonly bucket: LocationBucket
  readonly onSelect: (bucket: LocationBucket) => void
  /** How many cameras are starred — the Favourites row shows it, because an
   *  empty shortlist is worth knowing BEFORE pressing into an empty list. */
  readonly favouriteCount: number
  /** The icon each location carries, keyed by its folded name. A location
   *  missing from it draws no glyph at all — that is "nobody chose one", and
   *  it must not look like a choice. An empty map is the whole feature off,
   *  which is what an older hub gives us. */
  readonly icons?: ReadonlyMap<string, DrawableLocationIcon>
  /** The SITE ZONES, listed BEFORE the locations: a zone is the coarser
   *  question ("upstairs"). Empty on a hub that has none. */
  readonly zones?: readonly ZoneChip[]
  /** The hub's area rows; when set they replace `zones` and `locations`. */
  readonly areas?: AreaFacet | null
  /** The Motion ORDER toggle. Independent of the bucket: it orders whatever
   *  the selected row shows ("Esterno" + Motion = the outdoor cameras, most
   *  recent motion first), so pressing it never clears the selection. */
  readonly motionOrder: boolean
  readonly onToggleMotionOrder: () => void
}

/** One zone, reduced to what the facet lists. */
export type ZoneChip = LocationFacetZone

const ICON_SIZE = 16

export const CameraLocationBar = memo(function CameraLocationBar({
  locations,
  bucket,
  onSelect,
  favouriteCount,
  icons,
  zones = [],
  areas = null,
  motionOrder,
  onToggleMotionOrder,
}: CameraLocationBarProps) {
  const { t } = useTranslation()

  const groups = useMemo(
    () =>
      locationFacetGroups({
        locations,
        zones,
        favouriteCount,
        ...(areas !== null ? { areas } : {}),
        ...(icons !== undefined ? { icons } : {}),
        labels: {
          all: t('v2.events.all', 'All'),
          favourites: t('v2.cameras.favourites', 'Favourites'),
          zones: t('v2.cameras.locationZones', 'Zones'),
          locations: t('v2.cameras.locationRooms', 'Locations'),
        },
      }),
    [locations, zones, areas, favouriteCount, icons, t],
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
      accessibilityLabel={t('v2.cameras.locationFilter', 'Filter by location')}
    >
      <Selector
        kind="single"
        label={t('v2.cameras.locationFacet', 'Location')}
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
