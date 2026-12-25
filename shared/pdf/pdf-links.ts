/**
 * pdf-links — the one rule for an address inside a PDF: web pages only. The page asks it before it makes a spot
 * tappable, and the app asks it again before it opens anything (the page's word is not enough).
 */
const MAX_URL_LENGTH = 2_048

/** The address to open, normalised; `null` for anything but a plain http(s) address without a name or password in it. */
export function openableLink(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > MAX_URL_LENGTH || !/^https?:\/\//i.test(raw)) return null
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    if (url.username !== '' || url.password !== '' || url.hostname === '') return null
    return url.href
  } catch {
    return null
  }
}
