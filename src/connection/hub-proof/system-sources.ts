/** Where the app itself takes the randomness and the time for a proof. */
import { optionalModule } from '../../device-cert/optional-module.js'
import type { HubNonceSources } from './nonce.js'

export const systemNonceSources: HubNonceSources = {
  randomBytes: (length) => {
    // Native-backed and possibly absent from the installed binary: loaded on demand (see optional-module.ts).
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const crypto = optionalModule<typeof import('expo-crypto')>(() => require('expo-crypto'))
    if (crypto === null) throw new Error('expo-crypto is not part of this app build')
    // Not `getRandomBytes`: a development build may answer that one from `Math.random`.
    return crypto.getRandomValues(new Uint8Array(length))
  },
  monotonicNow: () => performance.now(),
}
