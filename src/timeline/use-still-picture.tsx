/**
 * use-still-picture — the picture of an entry that carries the ADDRESS of a still: one the provider holds, or one it
 * makes on demand. `null` when the entry carries neither, and the caller draws what it has instead.
 *
 * The still that EXISTS beats the one that has to be made: a served still is one GET, while the mint cuts one out of
 * a file through a bounded queue (D580). The two fail differently, so they are fetched differently:
 *
 *  - `served`: 200 or 404, nothing in between, so the image component can read every answer. It goes straight to it
 *    with the session header and the disk cache: the second look is instant and costs no request.
 *  - `mint`: it answers 204 while the queue drains. An image component cannot read a 204's disposition header, so it
 *    stays on the ladder of `useClipStill` (D563, D573).
 *
 * Every image and the ladder take the credential from `hub-image-source.ts` and from nowhere else.
 */
import React, { useCallback } from 'react'
import { ActivityIndicator, StyleSheet, Text } from 'react-native'
import { Image } from 'expo-image'
import { useTranslation } from 'react-i18next'

import { useKindPaint } from '../../shared/palette.js'
import { useServer } from '../app/ServerProvider.js'
import { useHeldHubUrl } from '../connection/use-held-hub-url.js'
import { useClipStill } from '../data/use-clip-still.js'
import { clipStillSource, type ClipStillAddresses } from '../lib/clip-still-source.js'
import { noteClipStill } from '../lib/clip-telemetry.js'
import { hubImageSource, hubRequestHeaders } from '../lib/hub-image-source.js'
import { KindGlyph, ThumbFrame } from './thumb-frame.js'

/** Below this the box holds a glyph and nothing else: two lines of 9 px would overflow it. The reason still reaches a
 *  screen reader through the `accessibilityLabel`. */
const CAPTION_MIN_HEIGHT_PX = 64

export interface StillPictureInput extends ClipStillAddresses {
  readonly className: string
  readonly width: number
  readonly height: number
  readonly contentFit?: 'cover' | 'contain'
}

/** The image component needs an absolute URL on a phone; a hub answer names a relative one. */
export function resolveHubMediaUrl(serverUrl: string | null, url: string): string {
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) return url
  if (serverUrl === null || serverUrl.length === 0) return url
  const base = serverUrl.replace(/\/+$/, '')
  return url.startsWith('/') ? `${base}${url}` : `${base}/${url}`
}

export function useStillPicture(input: StillPictureInput): React.JSX.Element | null {
  const { className, width, height, contentFit = 'cover' } = input
  const { token } = useServer()
  const { t } = useTranslation()
  const paint = useKindPaint()
  // Held across a closed socket: a tile on screen keeps its picture through a background and return.
  const serverUrl = useHeldHubUrl()
  const stillSource = clipStillSource(input)
  const servedStillUrl =
    stillSource !== null && stillSource.origin === 'served' ? resolveHubMediaUrl(serverUrl, stillSource.url) : null
  const stillUrl =
    stillSource === null || stillSource.origin === 'served' ? null : resolveHubMediaUrl(serverUrl, stillSource.url)
  const still = useClipStill(stillUrl, hubRequestHeaders(stillUrl, token, serverUrl)?.Authorization ?? null)

  const onServedStillLoad = useCallback((): void => {
    noteClipStill({ outcome: 'served', ms: 0 })
  }, [])
  const onServedStillError = useCallback((): void => {
    // The cache and the network are one path here, so a failure names itself
    // as one thing: the address answered, and not with a picture.
    noteClipStill({ outcome: 'failed', ms: 0 })
  }, [])

  // Counted although a tile the cache answers makes no request: a surface that asks for nothing and a surface that
  // renders nothing look identical from the hub.
  if (servedStillUrl !== null) {
    return (
      <ThumbFrame width={width} height={height}>
        <Image
          source={hubImageSource(servedStillUrl, token, serverUrl)}
          style={StyleSheet.absoluteFill}
          contentFit={contentFit}
          cachePolicy="memory-disk"
          onLoad={onServedStillLoad}
          onError={onServedStillError}
        />
      </ThumbFrame>
    )
  }
  if (still.phase === 'idle') return null

  // A tile is never blank with no explanation. While the provider's queue drains it SAYS it is waiting; when the
  // ladder runs out, or the camera says never, it names the reason. A code this build has never heard of falls back
  // to the provider's own sentence, rendered verbatim.
  const accentColor = paint(className)
  const words = still.messageKey !== null ? t(still.messageKey) : (still.reason ?? '')
  const caption =
    height >= CAPTION_MIN_HEIGHT_PX ? (
      <Text numberOfLines={2} style={[styles.caption, { color: accentColor }]}>
        {words}
      </Text>
    ) : null
  if (still.phase === 'loading') {
    return (
      <ThumbFrame width={width} height={height} style={styles.centred} accessibilityLabel={still.messageKey ?? words}>
        <ActivityIndicator size="small" color={accentColor} />
        {caption}
      </ThumbFrame>
    )
  }
  if (still.phase === 'refused') {
    return (
      <ThumbFrame
        width={width}
        height={height}
        style={[styles.centred, { backgroundColor: accentColor + '1A' }]}
        accessibilityLabel={still.messageKey ?? words}
      >
        <KindGlyph className={className} size={Math.min(width, height) * 0.3} color={accentColor} />
        {caption}
      </ThumbFrame>
    )
  }
  if (still.uri === null) return null
  return (
    <ThumbFrame width={width} height={height}>
      <Image
        source={hubImageSource(still.uri, token, serverUrl)}
        style={StyleSheet.absoluteFill}
        contentFit={contentFit}
        cachePolicy="memory-disk"
      />
    </ThumbFrame>
  )
}

const styles = StyleSheet.create({
  centred: { alignItems: 'center', justifyContent: 'center' },
  caption: {
    fontSize: 9,
    lineHeight: 11,
    marginTop: 4,
    paddingHorizontal: 4,
    textAlign: 'center',
  },
})
