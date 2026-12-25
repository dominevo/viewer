/**
 * pdf-links — the one rule for an address inside a PDF: web pages only. The page asks it before it makes a spot
 * tappable, and the app asks it again before it opens anything (the page's word is not enough).
 */
const MAX_URL_LENGTH = 2_048
/** The longest name DNS can carry. The host is shown whole, so a longer one would push the answer buttons off the screen. */
const MAX_HOST_LENGTH = 253
/** What follows the host is cut here for reading: a long address must not push the answer buttons off the screen. */
const MAX_SHOWN_REST = 120

/** The address to open, normalised; `null` for anything but a plain http(s) address without a name or password in it. */
export function openableLink(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > MAX_URL_LENGTH || !/^https?:\/\//i.test(raw)) return null
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    if (url.username !== '' || url.password !== '' || url.hostname === '' || url.hostname.length > MAX_HOST_LENGTH) return null
    return url.href
  } catch {
    return null
  }
}

/** An address that passed `openableLink`, for the question before it opens: the site whole on its own line, then the rest, cut. */
export function linkForPerson(address: string): string {
  const url = new URL(address)
  const site = `${url.protocol}//${url.host}`
  const rest = `${url.pathname}${url.search}${url.hash}`
  if (rest === '/') return site
  return `${site}\n${rest.length > MAX_SHOWN_REST ? `${rest.slice(0, MAX_SHOWN_REST)}…` : rest}`
}
