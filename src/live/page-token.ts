/** page-token: a renewed login for a page that is already loaded (D812), as the script the native host injects. */
export const pageTokenScript = (token: string): string =>
  `window.__dominevoEmbedPage&&window.__dominevoEmbedPage.setToken&&window.__dominevoEmbedPage.setToken(${JSON.stringify(token)}); true;`
