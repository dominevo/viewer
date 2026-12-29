/** The verifier of the web and desktop app, or `null`: ask before asking a hub for a proof. */
import type { Es256Verifier } from './es256.js'
import { webCryptoEs256 } from './web-es256.js'

export const appEs256: Es256Verifier | null = webCryptoEs256(typeof crypto === 'undefined' ? undefined : crypto.subtle)
