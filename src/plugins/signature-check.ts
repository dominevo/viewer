/**
 * signature-check — checks the signature of one app build, records what came out and logs it (planning#909). Nobody waits
 * for it and it never throws: no answer changes which build runs.
 *
 * A phone only. A browser gets the shell itself from the same hub, so there is nothing to hold an app of that hub against.
 */
import { log } from '../lib/logger.js'
import type { BuildProof } from './build-proof.js'
import { buildSignatureState, NOT_KNOWN, type AppPublisher, type BuildSignatureState, type OurApps } from './build-signature.js'
import type { RecordedSignature } from './build-signature-store.js'
import { buildKey } from './held-index.js'
import type { PluginRef } from './plugin-ref.js'
import type { AppBuildVerifier } from '@dominevo/types/client'

/** One build that is here, and what is known of it. */
export interface BuildCopy {
  readonly family: string
  readonly build: string
  readonly addonId: string
  readonly appId: string
  readonly publisher: AppPublisher
  readonly version: string | null
  /** `null`: nothing kept says what was signed, which is not the same as unsigned. */
  readonly proof: BuildProof | null
  readonly source: string
}

export type SignatureChecker = (copy: BuildCopy) => Promise<void>

export const copyOf = (ref: PluginRef, build: string, version: string | null, proof: BuildProof | null, source: string): BuildCopy => ({
  family: ref.family,
  build,
  addonId: ref.signed.addonId,
  appId: ref.signed.appId,
  publisher: ref.publisher,
  version: proof?.version ?? version,
  proof,
  source,
})

export interface SignatureCheckDeps {
  readonly digest: (source: string) => Promise<string>
  readonly verifier: AppBuildVerifier | null
  readonly ours: OurApps
  readonly record: (key: string, signature: RecordedSignature) => void
}

const levelOf = ({ state, reason }: BuildSignatureState): 'info' | 'error' | null => {
  if (state === 'bad-signature' || state === 'key-changed' || reason === 'no-signature-key-accepted') return 'error'
  return state === 'unsigned' || state === 'unknown' ? 'info' : null
}

/** One checker per run: a build of which the same things are known is checked once. */
export function createSignatureCheck({ digest, verifier, ours, record }: SignatureCheckDeps): SignatureChecker {
  const asked = new Set<string>()
  const answer = async ({ addonId, appId, publisher, proof, source }: BuildCopy): Promise<BuildSignatureState> => {
    if (proof === null) return NOT_KNOWN
    const nativeSha256 = await digest(source).catch(() => null)
    return buildSignatureState({ signed: { addonId, appId, ...proof }, publisher, nativeSha256, verifier, ours })
  }
  return async (copy) => {
    const { family, build, addonId, appId, publisher, version, proof } = copy
    const question = JSON.stringify([family, build, publisher, proof])
    if (asked.has(question)) return
    asked.add(question)
    try {
      const said = await answer(copy)
      record(buildKey(family, build), { ...said, appId, version })
      const level = levelOf(said)
      if (level !== null) log[level]('plugin', 'signature of an app build', { app: appId, addon: addonId, version, result: said.state, reason: said.reason })
    } catch (e) {
      log.info('plugin', 'the signature of an app build could not be looked at', { app: appId, addon: addonId, version, error: e instanceof Error ? e.message : String(e) })
    }
  }
}
