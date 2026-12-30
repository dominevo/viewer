/**
 * same-page: whether two addresses are one page of a web view. The fragment is a place in the page, not another one.
 *
 * Compared as text: the system may hand an address back written another way (an escape, the case of the host, the
 * default port, and on iOS a folder under `/private`), and none of those is another page.
 */
const decoded = (address: string): string => {
  try {
    return decodeURIComponent(address)
  } catch {
    // A broken escape: compared as written.
    return address
  }
}

const pageOf = (address: string): string =>
  decoded(address.split('#')[0] ?? '')
    .replace(/^file:\/\/\/private\/var\//, 'file:///var/')
    .replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?]*/i, (origin) =>
      origin.toLowerCase().replace(/^(https:\/\/.*):443$/, '$1').replace(/^(http:\/\/.*):80$/, '$1'),
    )

export function isSamePage(asked: string, given: string): boolean {
  return pageOf(asked) === pageOf(given)
}
