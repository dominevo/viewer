/**
 * build-proof — what the signature of an app build speaks for, from the hub's list to the copy on the phone
 * (planning#909). Data only: whether a signature holds is `build-signature.ts`'s. Pure.
 */
import type { AppBuildSignature } from '@dominevo/types'

import { isRecord } from '../data/cap-query.js'

export const CHECKSUM = /^[0-9a-f]{64}$/
/** The longest a signature may be: base64 of 64 bytes, and a key name nobody would make longer. */
const [MAX_KEY_ID, MAX_VALUE] = [64, 88]

/** What the hub says of a build it lists: everything a signature is made over, and the signature. */
export interface SignedBuild {
  readonly addonId: string
  readonly appId: string
  readonly version: string
  readonly hostApi: number
  /** The checksum of each file, `null` when the hub did not give it: not known, which says nothing against the build. */
  readonly nativeSha256: string | null
  readonly webSha256: string | null
  /** `null`: the build is not signed. */
  readonly signature: AppBuildSignature | null
}

/**
 * The part of it kept beside a copy on the phone. The name of the copy is the checksum of the native file, and the
 * family says the addon and the app. `version` is the one the hub listed WITH the signature: the hub may call the same
 * bytes something else later, which moves the label of the copy and not this. Nothing here proves it was the signed one.
 */
export type BuildProof = Pick<SignedBuild, 'version' | 'hostApi' | 'webSha256' | 'signature'>

/** By build. */
export type BuildProofs = Readonly<Record<string, BuildProof>>

/** A signature that cannot be read, or is longer than any is, is none: the build is then unsigned, and stays in the list. */
export function parseSignature(raw: unknown): AppBuildSignature | null {
  if (!isRecord(raw)) return null
  const { keyId, value } = raw
  const fits = (text: unknown, max: number): text is string => typeof text === 'string' && text !== '' && text.length <= max
  return fits(keyId, MAX_KEY_ID) && fits(value, MAX_VALUE) ? { keyId, value } : null
}

export const proofOf = ({ version, hostApi, webSha256, signature }: SignedBuild): BuildProof => ({ version, hostApi, webSha256, signature })

/** The proofs an index holds. One that cannot be read is left out: its copy reads as not known. */
export function parseProofs(raw: unknown): BuildProofs {
  if (!isRecord(raw)) return {}
  return Object.fromEntries(
    Object.entries(raw).flatMap(([build, proof]): [string, BuildProof][] => {
      if (!CHECKSUM.test(build) || !isRecord(proof)) return []
      const { version, hostApi, webSha256 } = proof
      if (typeof version !== 'string' || version === '' || typeof hostApi !== 'number') return []
      return [[build, { version, hostApi, webSha256: typeof webSha256 === 'string' && CHECKSUM.test(webSha256) ? webSha256 : null, signature: parseSignature(proof.signature) }]]
    }),
  )
}

/** How much a proof says: nothing without a signature, all of it only with the other file's checksum too. */
const weight = ({ signature, webSha256 }: BuildProof): number => (signature === null ? 0 : webSha256 === null ? 1 : 2)

/**
 * The proof to keep of two for the same bytes: the later one only when it says more. Always one of them whole, never a mix.
 * It counts what is there and checks nothing; once signatures are checked here, only a VALID one may replace another.
 */
export function betterProof(before: BuildProof | undefined, later: BuildProof): BuildProof {
  return before !== undefined && weight(later) <= weight(before) ? before : later
}

export const mergedProofs = (before: BuildProofs, later: BuildProofs): BuildProofs =>
  Object.entries(later).reduce<BuildProofs>((all, [build, proof]) => ({ ...all, [build]: betterProof(all[build], proof) }), before)
