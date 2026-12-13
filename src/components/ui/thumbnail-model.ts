/** `DataListRow` thumbnails, pure: which decoder an address needs. */

/** How a thumbnail image is fitted into its box: whole, never cropped (a logo is not a photo). */
export const THUMB_RESIZE_MODE = 'contain' as const

/**
 * Whether the address is an SVG, which the native `Image` cannot decode (iOS / Android). The caller's
 * `mediaType` wins when it states one; otherwise the path's extension (query and fragment ignored)
 * or a `data:image/svg+xml` prefix decides. Unknown = raster, the safe default for an image.
 */
export function isSvgThumbnail(uri: string, mediaType?: string): boolean {
  if (mediaType !== undefined && mediaType.trim() !== '') return mediaType.toLowerCase().includes('svg')
  if (/^data:image\/svg\+xml/i.test(uri)) return true
  const path = uri.split(/[?#]/, 1)[0] ?? ''
  return /\.svgz?$/i.test(path)
}
