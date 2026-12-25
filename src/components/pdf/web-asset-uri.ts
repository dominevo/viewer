/**
 * web-asset-uri — the address of a bundled file on the web. Metro's web build turns such an import into the address itself or
 * an object that holds it, not into the number the phone gets; the type of `*.html` describes the phone.
 */
export function webAssetUri(asset: unknown): string | null {
  const uri: unknown = typeof asset === 'object' && asset !== null ? Reflect.get(asset, 'uri') : asset
  return typeof uri === 'string' && uri !== '' ? uri : null
}
