/** The signature check of THIS phone, one for the run: `signature-check.ts` over its hash, its keys and the store. */
import { APP_BUILD_VERIFIER } from './app-build-verifier.js'
import { useBuildSignatureStore } from './build-signature-store.js'
import { OUR_APPS } from './build-signature.js'
import { sha256Hex } from './sha256.js'
import { createSignatureCheck, type SignatureChecker } from './signature-check.js'

let shared: SignatureChecker | null = null

export function phoneSignatureCheck(): SignatureChecker {
  shared ??= createSignatureCheck({ digest: sha256Hex, verifier: APP_BUILD_VERIFIER, ours: OUR_APPS, record: useBuildSignatureStore.getState().record })
  return shared
}
