/**
 * build-signature — the state of an app build's signature, as the shell says it (planning#909). Pure: the verifier and the
 * keys are handed in. The words and the decision are `@dominevo/types`'; added here is only `unknown` for the cases where
 * the library cannot be asked. It answers, and decides nothing about which build runs.
 */
import type { AppAuthor } from '@dominevo/types'
import { appBuildSignatureState, type AppBuildKeyring, type AppBuildSignatureReason, type AppBuildSignatureState, type AppBuildTrust, type AppBuildVerifier } from '@dominevo/types/client'

import type { SignedBuild } from './build-proof.js'

/** What the hub says of who publishes an app; each is `null` from a hub that does not say it. */
export interface AppPublisher {
  readonly packageName: string | null
  readonly author: AppAuthor | null
}

/** The packages this project publishes, and the public keys it signs them with. */
export interface OurApps {
  readonly packageNames: ReadonlySet<string>
  readonly keys: AppBuildKeyring
  readonly devKeys?: AppBuildKeyring
}

/** Both are filled together, once the keys exist. */
export const OUR_APPS: OurApps = { packageNames: new Set(), keys: {} }

export interface BuildSignatureState {
  readonly state: AppBuildSignatureState
  /** The library's word; `null` when it was not asked. */
  readonly reason: AppBuildSignatureReason | null
}

export interface BuildSignatureQuestion {
  /** What the hub, or the proof beside a copy, says of the build. */
  readonly signed: Omit<SignedBuild, 'nativeSha256'>
  readonly publisher: AppPublisher
  /** The checksum of the bytes that are here, not the one in the list; `null` when they could not be hashed. */
  readonly nativeSha256: string | null
  /** `null`: this app has no way to check a signature. */
  readonly verifier: AppBuildVerifier | null
  readonly ours: OurApps
}

export const NOT_KNOWN: BuildSignatureState = { state: 'unknown', reason: null }

/** For a build with no signature, where the library asks its verifier nothing. */
const NOT_ASKED: AppBuildVerifier = { fingerprintOf: () => null, verify: () => false }

export function buildSignatureState({ signed, publisher, nativeSha256, verifier, ours }: BuildSignatureQuestion): BuildSignatureState {
  const { signature, ...names } = signed
  const { packageName, author } = publisher
  const mine = packageName !== null && ours.packageNames.has(packageName)
  // Nothing to hold a signature against: no verifier, no name to be part of the signed text, or no key of ours yet.
  if (signature !== null && (verifier === null || packageName === null || (mine && Object.keys(ours.keys).length === 0))) return NOT_KNOWN
  const trust: AppBuildTrust = mine ? { kind: 'ours', keys: ours.keys, devKeys: ours.devKeys } : { kind: 'author', author }
  try {
    return appBuildSignatureState({ build: { ...names, packageName: packageName ?? '', nativeSha256 }, signature, trust, verifier: verifier ?? NOT_ASKED })
  } catch {
    // The library's verifier may not throw; one that does says nothing about the signature.
    return NOT_KNOWN
  }
}
