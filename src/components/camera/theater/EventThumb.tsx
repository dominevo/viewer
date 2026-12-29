/**
 * EventThumb — renders a thumbnail for a single timeline item (a track-shaped
 * ObjectEvent).
 *
 * Loading strategy (in priority order):
 *  0. A still the row names, served or made on demand (`useStillPicture`).
 *  1. An explicit `event.mediaUrl` — clip-visit cards stamp the main-event
 *     snapshot here. Track cards leave it unset (stamped raw-event URLs 404).
 *  2. The address `thumbMediaAddress` resolves — the FULL 640×360 crop (16:9,
 *     matching the card box), rendered with the Bearer header (`useServer()`
 *     token). A TRACK goes through the owner ladder
 *     `…/event-media/o/track/<trackId>` ("best media of this track"), never
 *     guessed from a string's shape (D482).
 *
 *     Addressed by `trackId`, never by `event.id` (the track's `bestEventId`):
 *     D482 removed the bare `<prefix>/<id>` form the old code fetched
 *     because `bestEventId` is a POLYMORPHIC pointer (an object-event id, a
 *     trackId, or a media key) and an owner is `(table, id)` — half of that
 *     is not a question the plane can answer any more. Every track-shaped
 *     `ObjectEvent` carries its own `trackId` (`trackToTimelineEvent`), so
 *     this never has to guess.
 *  3. On image error: if `opts.fallbackAddress` is set (the visit's own
 *     ANALYTICS object event, when `mediaFallbackId` names one), try THAT
 *     address over HTTP. Otherwise the class icon. Never `getEventMedia`.
 *  4. Final fallback: a lucide class icon tinted by `colorForEventType`.
 *
 * The component never throws. All error paths are handled internally.
 * Memoized via `React.memo`.
 */

import React, { memo } from 'react'
import { View, StyleSheet, Text } from 'react-native'
import { Image } from 'expo-image'

import { useServer } from '../../../app/ServerProvider.js'
import { useHeldHubUrl } from '../../../connection/use-held-hub-url.js'
import { useEventMedia } from '../../../data/use-event-media.js'
import { useKindPaint } from '../../../../shared/palette.js'
import { thumbMediaAddress } from './thumb-address.js'
import { hubImageSource } from '../../../lib/hub-image-source.js'
import type { ObjectEvent } from '../../../timeline/event-cluster.js'
import { KindGlyph, KindGlyphThumb, ThumbFrame } from '../../../timeline/thumb-frame.js'
import { resolveHubMediaUrl, useStillPicture } from '../../../timeline/use-still-picture.js'
import { thumbFallbackLayout } from './thumb-text.js'
import { useTheme } from '../../../theme/theme-provider.js'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface EventThumbProps {
  readonly event: ObjectEvent
  readonly width: number
  readonly height: number
  /**
   * How the crop fills its box. Timeline / grid cards use `cover` (default) — a
   * 16:9 crop in a 16:9 box fills edge-to-edge. Detail HEROES pass `contain` so a
   * crop of a different aspect (a square subject thumbnail) is shown FIT
   * (letterboxed) and never cropped.
   */
  readonly contentFit?: 'cover' | 'contain'
}

// ─── Component ───────────────────────────────────────────────────────────────

export const EventThumb = memo(function EventThumb({
  event,
  width,
  height,
  contentFit = 'cover',
}: EventThumbProps) {
  const { token } = useServer()
  const paint = useKindPaint()
  const { colors } = useTheme()
  // Held across a closed socket: a tile on screen keeps its picture through a background and return.
  const serverUrl = useHeldHubUrl()
  // A row that names a still is drawn from it, before the event's own media.
  const still = useStillPicture({
    thumbnailUrl: event.thumbnailUrl,
    thumbnailMintUrl: event.thumbnailMintUrl,
    className: event.className,
    width,
    height,
    contentFit,
  })
  // Clip-visit cards stamp the main-event snapshot on `event.mediaUrl`. Track
  // cards leave it unset: a raw-event URL 404s, and the data-plane by id is
  // the crop that actually exists. Passing a snapshot skips the event-id fetch.
  const snapshotUrl =
    typeof event.mediaUrl === 'string' && event.mediaUrl.length > 0
      ? resolveHubMediaUrl(serverUrl, event.mediaUrl)
      : undefined
  // The address for this item — never `event.id` (D482: `bestEventId` is a
  // polymorphic pointer, not an owner). A card with nothing to address falls
  // straight to the class glyph rather than guess an owner type from
  // `event.id`'s shape. See `thumbMediaAddress`.
  const primaryAddress = thumbMediaAddress(event, snapshotUrl !== undefined)
  // Cluster cards show the detection SUBJECT crop (16:9) via the direct HTTP
  // data-plane. `directDefaultKind` omits `?kind` so the server's default
  // resolver serves the subject crop — a per-event `crop`, else the track's
  // `thumbnail` crop — never the `keyFrame` full frame that `?kind=crop` wrongly
  // prefers for the ~70% of items whose id is a track id (empirically: 65% of
  // 104's tiles were full frames under `?kind=crop`, 0% here). `preferKind`
  // `preferKind` still names the HTTP `?kind=` when `directDefaultKind` is off.
  const { uri, failed, onError } = useEventMedia(
    primaryAddress,
    snapshotUrl,
    snapshotUrl !== undefined ? undefined : 'crop',
    {
      variant: 'full',
      directDefaultKind: true,
      deviceId: event.deviceId,
      // The RECOVERY address, and only that: it must not mint the primary
      // URL, or the card would silently stop showing the visit snapshot it is
      // supposed to show. With a snapshot present the card's own `id` is an
      // opaque CLIP id the data plane cannot resolve, so a dead `mediaUrl`
      // went straight to the class glyph — for exactly the cards whose URL is
      // least trustworthy (the hub stamps `thumbnail` unvouched; 35% of them
      // 404 on a measured camera). `mediaFallbackId` names the visit's own
      // ANALYTICS event — an `object`-owned row, never a guess.
      ...(event.mediaFallbackId !== undefined
        ? { fallbackAddress: { kind: 'owner', ownerType: 'object', ownerId: event.mediaFallbackId } }
        : {}),
    },
  )

  if (still !== null) return still

  // Show icon when all image sources are exhausted or no media exists.
  if (failed || uri === null) {
    const layout = thumbFallbackLayout(event, height)
    if (layout.mode === 'icon') return <KindGlyphThumb className={event.className} width={width} height={height} />
    const accentColor = paint(event.className)
    return (
      <ThumbFrame width={width} height={height} style={[styles.textContainer, { backgroundColor: accentColor + '1A' }]}>
        <View style={styles.textCorner}>
          <KindGlyph className={event.className} size={Math.min(width, height) * 0.2} color={accentColor} />
        </View>
        {layout.title !== null ? (
          <Text numberOfLines={1} style={[styles.textTitle, { color: colors.foreground }]}>
            {layout.title}
          </Text>
        ) : null}
        {layout.subtitle !== null ? (
          <Text numberOfLines={1} style={[styles.textSubtitle, { color: colors.foregroundMuted }]}>
            {layout.subtitle}
          </Text>
        ) : null}
        {layout.body !== null ? (
          <Text numberOfLines={layout.bodyLines} style={[styles.textBody, { color: colors.foreground }]}>
            {layout.body}
          </Text>
        ) : null}
      </ThumbFrame>
    )
  }

  return (
    <ThumbFrame width={width} height={height}>
      <Image
        source={hubImageSource(uri, token, serverUrl)}
        style={StyleSheet.absoluteFill}
        // Cards use `cover` (16:9 crop in a 16:9 box, no letterbox bars); detail
        // heroes pass `contain` so a differently-shaped crop is shown FIT, never
        // cropped.
        contentFit={contentFit}
        cachePolicy="memory-disk"
        onError={onError}
      />
    </ThumbFrame>
  )
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  textContainer: {
    justifyContent: 'center',
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  textCorner: {
    position: 'absolute',
    top: 3,
    right: 3,
  },
  textTitle: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    paddingRight: 16,
  },
  textSubtitle: {
    fontSize: 10,
    lineHeight: 13,
    fontStyle: 'italic',
  },
  textBody: {
    fontSize: 10,
    lineHeight: 13,
  },
})
