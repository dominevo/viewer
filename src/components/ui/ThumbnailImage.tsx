/**
 * ThumbnailImage — the image of a `DataListRow` thumbnail, fitted whole (`contain`) into its box.
 * A raster goes through `Image`. An SVG cannot (the native `Image` does not decode it, so an addon
 * logo fell back to the glyph on iOS / Android): its text is fetched here WITH the caller's headers
 * (`SvgUri` sends none) and drawn with `SvgXml`. Any failure calls `onError` so the row falls back.
 */
import React, { useEffect, useState } from 'react'
import { Image, type StyleProp, type ImageStyle } from 'react-native'
import { SvgXml } from 'react-native-svg'

import { isSvgThumbnail, THUMB_RESIZE_MODE } from './thumbnail-model.js'

export interface ThumbnailImageProps {
  readonly uri: string
  readonly headers?: Record<string, string>
  /** An explicit media type (`image/svg+xml`) when the address has no extension. */
  readonly mediaType?: string
  readonly size: number
  readonly style?: StyleProp<ImageStyle>
  readonly onError: () => void
}

export function ThumbnailImage({ uri, headers, mediaType, size, style, onError }: ThumbnailImageProps): React.JSX.Element | null {
  if (isSvgThumbnail(uri, mediaType)) return <SvgThumbnail uri={uri} headers={headers} size={size} onError={onError} />
  return (
    <Image
      source={{ uri, ...(headers !== undefined ? { headers } : {}) }}
      style={style}
      resizeMode={THUMB_RESIZE_MODE}
      onError={onError}
    />
  )
}

function SvgThumbnail({ uri, headers, size, onError }: Pick<ThumbnailImageProps, 'uri' | 'headers' | 'size' | 'onError'>): React.JSX.Element | null {
  const [xml, setXml] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    setXml(null)
    fetch(uri, headers !== undefined ? { headers } : undefined)
      .then((res) => {
        if (!res.ok) throw new Error(`thumbnail ${String(res.status)}`)
        return res.text()
      })
      .then((text) => {
        if (!live) return
        if (!/<svg[\s>]/i.test(text)) throw new Error('thumbnail is not an SVG')
        setXml(text)
      })
      .catch(() => {
        if (live) onError()
      })
    return () => {
      live = false
    }
    // the row re-keys by uri; the headers object is rebuilt each render and must not refetch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uri])
  if (xml === null) return null
  return <SvgXml xml={xml} width={size} height={size} preserveAspectRatio="xMidYMid meet" onError={onError} />
}
