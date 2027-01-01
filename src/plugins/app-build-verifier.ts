/**
 * app-build-verifier — the Ed25519 and sha256 that app build signatures are checked with (planning#909). It has to be pure
 * JavaScript, so that it ships with an update of the app. While there is none, a signed build reads `unknown`.
 */
import type { AppBuildVerifier } from '@dominevo/types/client'

export const APP_BUILD_VERIFIER: AppBuildVerifier | null = null
