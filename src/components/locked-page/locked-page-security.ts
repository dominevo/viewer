/** locked-page-security — what a bundled page that opens somebody else's file may do, as values a spec can read. */

/** Scripts only: no `allow-same-origin`, so the frame has an origin of its own and sees no cookie, no storage and no app. */
export const LOCKED_FRAME_SANDBOX = 'allow-scripts'

/** One spelling per file: the system may answer with other escapes, or with the `/private` that `/var` stands for on iOS. */
function plain(address: string): string {
  const bare = (address.split('#')[0] ?? address).replace(/^file:\/\/\/private\/var\//, 'file:///var/')
  try {
    return decodeURIComponent(bare)
  } catch {
    return bare
  }
}

/** The WebView loads the bundled file and nothing after it: any other address, a link's included, is refused. */
export function isLockedPageAddress(url: string, pageUri: string): boolean {
  return plain(url) === plain(pageUri)
}

/** The WebView stands somewhere else. Before its first page it reports no address, or an empty document. */
export function isForeignAddress(url: string, pageUri: string): boolean {
  return url !== '' && url !== 'about:blank' && !isLockedPageAddress(url, pageUri)
}
