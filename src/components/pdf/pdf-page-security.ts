/** pdf-page-security — what the page that draws an untrusted PDF may do, as values a spec can read. */

/** Scripts only: no `allow-same-origin`, so the frame has an origin of its own and sees no cookie, no storage and no app. */
export const PDF_FRAME_SANDBOX = 'allow-scripts'

/** The WebView loads the bundled file and nothing after it: any other address, a link's included, is refused. */
export function isPdfPageAddress(url: string, pageUri: string): boolean {
  const bare = (address: string): string => address.split('#')[0] ?? address
  return bare(url) === bare(pageUri)
}
