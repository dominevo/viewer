/**
 * MediaStageImage — the picture on the media viewer's stage, plain or zoomable (planning#1577).
 *
 * The zoom is `ZoomableImage`, the one the event gallery uses: pinch and drag on a phone, wheel and drag with a mouse,
 * double tap on both.
 */
import React, { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Image } from 'expo-image'
import type { GestureType } from 'react-native-gesture-handler'
import { ZoomableImage } from '../camera/theater/detail/ZoomableImage.js'

/** Where the decoded picture may be kept: in memory only, or also as a file on the device. */
export type MediaImageCache = 'memory' | 'memory-disk'

export interface MediaStageZoom {
  readonly width: number
  readonly height: number
  /** The page scroll around the stage, which waits for a pinch. */
  readonly hostScroll: GestureType
}

export interface MediaStageImageProps {
  readonly url: string
  readonly headers?: Record<string, string>
  readonly cache: MediaImageCache
  readonly zoom?: MediaStageZoom
  readonly onError: () => void
}

/**
 * The decoder keeps as many pixels as the view has, so a picture laid out at the stage's size is soft as soon as it is
 * enlarged. Laid out at twice the size and drawn at half, it stays sharp at 2x with a memory cost that the stage bounds.
 */
const ZOOM_DETAIL = 2

export function MediaStageImage({ url, headers, cache, zoom, onError }: MediaStageImageProps): React.ReactElement {
  const [aspect, setAspect] = useState<number | undefined>(undefined)
  const picture = (
    <Image
      source={headers === undefined ? { uri: url } : { uri: url, headers }}
      style={StyleSheet.absoluteFill}
      contentFit="contain"
      cachePolicy={cache}
      transition={120}
      // A browser would drag the `img` away as a file, and cancel the pan.
      draggable={zoom === undefined ? undefined : false}
      onLoad={zoom === undefined ? undefined : ({ source }) => setAspect(source.height > 0 ? source.width / source.height : undefined)}
      onError={onError}
    />
  )
  if (zoom === undefined) return picture
  const { width, height, hostScroll } = zoom
  return (
    <ZoomableImage width={width} height={height} resetKey={url} contentAspect={aspect} hostScroll={hostScroll} letterbox="none">
      <View
        style={{
          position: 'absolute',
          width: width * ZOOM_DETAIL,
          height: height * ZOOM_DETAIL,
          left: (width - width * ZOOM_DETAIL) / 2,
          top: (height - height * ZOOM_DETAIL) / 2,
          transform: [{ scale: 1 / ZOOM_DETAIL }],
        }}
      >
        {picture}
      </View>
    </ZoomableImage>
  )
}
