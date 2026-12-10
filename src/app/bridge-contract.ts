import contract from './bridge-contract.json'

/**
 * The MINIMUM desktop shell `DESKTOP_BRIDGE_API` this bundle needs, written into `viewer-manifest.json`
 * so the shell can refuse a bundle it cannot serve. Bump it only when the bundle starts REQUIRING a newer
 * shell bridge. Today the one hard requirement is `findDesktopBridge` (`prepareHub`, `openAuthSession`,
 * API 1); app views (2) and the shell version (3) are optional extras gated by `shellExtras`.
 * The single source is `bridge-contract.json`, shared with `scripts/lib/viewer-manifest.js`.
 */
export const BRIDGE_CONTRACT: number = contract.bridgeContract
