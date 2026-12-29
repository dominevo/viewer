/** The verifier of this installed app, or `null`: ask before asking a hub for a proof. The web build has its own file. */
import native from 'dominevo-device-key'
import type { Es256Verifier } from './es256.js'
import { nativeEs256 } from './native-es256.js'

export const appEs256: Es256Verifier | null = nativeEs256(native)
