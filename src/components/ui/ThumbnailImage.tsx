/**
 * ThumbnailImage — the image of a `DataListRow` thumbnail, fitted whole (`contain`) into its box.
 * A raster goes through `Image`. An SVG cannot (the native `Image` does not decode it, so an addon
 * logo fell back to the glyph on iOS / Android): its text is fetched here WITH the caller's headers
 * (`SvgUri` sends none) and drawn with `SvgXml`. Any failure calls `onError` so the row falls back.
 */
import React, { useEffect, useState } from 'react'
import { Image, Platform, type StyleProp, type ImageStyle } from 'react-native'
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
  // The browser decodes SVG itself (and a header fetch would add CORS risk): only the native apps fetch the text.
  if (Platform.OS !== 'web' && isSvgThumbnail(uri, mediaType)) return <SvgThumbnail uri={uri} headers={headers} size={size} onError={onError} />
  return (
    <Image
      source={{ uri, ...(headers !== undefined ? { headers } : {}) }}
      style={style}
      resizeMode={THUMB_RESIZE_MODE}
      onError={onError}
    />
  )
}

/** Recently fetched SVG text by address + header identity, so recycled rows do not refetch. */
const SVG_CACHE_MAX = 64
const svgCache = new Map<string, string>()

export function svgCacheKey(uri: string, headers?: Record<string, string>): string {
  const h = headers === undefined ? '' : Object.keys(headers).sort().map((k) => `${k}=${headers[k] ?? ''}`).join('&')
  return `${uri}\n${h}`
}

function cacheGet(key: string): string | undefined {
  const hit = svgCache.get(key)
  if (hit === undefined) return undefined
  svgCache.delete(key)
  svgCache.set(key, hit)
  return hit
}

function cachePut(key: string, text: string): void {
  svgCache.delete(key)
  svgCache.set(key, text)
  while (svgCache.size > SVG_CACHE_MAX) {
    const oldest = svgCache.keys().next()
    if (oldest.done === true) break
    svgCache.delete(oldest.value)
  }
}

export function clearSvgThumbnailCache(): void {
  svgCache.clear()
}

function SvgThumbnail({ uri, headers, size, onError }: Pick<ThumbnailImageProps, 'uri' | 'headers' | 'size' | 'onError'>): React.JSX.Element | null {
  const key = svgCacheKey(uri, headers)
  const [xml, setXml] = useState<string | null>(() => cacheGet(key) ?? null)
  useEffect(() => {
    const cached = cacheGet(key)
    if (cached !== undefined) {
      setXml(cached)
      return undefined
    }
    setXml(null)
    const abort = new AbortController()
    fetch(uri, { ...(headers !== undefined ? { headers } : {}), signal: abort.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`thumbnail ${String(res.status)}`)
        return res.text()
      })
      .then((text) => {
        if (abort.signal.aborted) return
        if (!/<svg[\s>]/i.test(text)) throw new Error('thumbnail is not an SVG')
        cachePut(key, text)
        setXml(text)
      })
      .catch(() => {
        if (!abort.signal.aborted) onError()
      })
    return () => {
      abort.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  if (xml === null) return null
  return <SvgXml xml={xml} width={size} height={size} preserveAspectRatio="xMidYMid meet" onError={onError} />
}
