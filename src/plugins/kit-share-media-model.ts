/** `useKitShareMedia`, pure: the file name and mime an image / media URL is handed over with. */

const MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  pdf: 'application/pdf',
}

const EXTENSION_BY_MIME: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'application/pdf': 'pdf',
}

/** The last path segment of a URL, query and fragment dropped; `''` when there is none. */
function lastSegment(url: string): string {
  const path = url.split(/[?#]/, 1)[0] ?? ''
  const segment = path.split('/').filter((s) => s !== '').pop() ?? ''
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

function extensionOf(name: string): string | null {
  const dot = name.lastIndexOf('.')
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toLowerCase() : null
}

/** The mime the request names, else the one the name or URL's extension implies, else `fallback` (a hub still is a JPEG). */
export function mediaMimeType(url: string, fileName?: string, mimeType?: string, fallback = 'image/jpeg'): string {
  if (mimeType !== undefined && mimeType !== '') return mimeType
  const ext = extensionOf(fileName ?? '') ?? extensionOf(lastSegment(url))
  return (ext !== null ? MIME_BY_EXTENSION[ext] : undefined) ?? fallback
}

/** The name offered to the destination: the one given, else the URL's file name, always with an extension that matches the mime. */
export function mediaFileName(url: string, fileName: string | undefined, mime: string): string {
  const base = fileName !== undefined && fileName !== '' ? fileName : lastSegment(url)
  const named = base === '' ? 'media' : base
  if (extensionOf(named) !== null) return named
  return `${named}.${EXTENSION_BY_MIME[mime] ?? 'jpg'}`
}
