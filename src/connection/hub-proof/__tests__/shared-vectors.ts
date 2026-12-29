import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { z } from 'zod'

const VECTORS = '@dominevo/types/hub-proof-vectors.json'

export interface VectorSources {
  /** `HUB_PROOF_VECTORS`: a file to run instead, before a release has it. */
  readonly named: string | undefined
  /** Path of a file of an installed package, or `null`. */
  readonly installed: (id: string) => string | null
  /** Does the installed `@dominevo/types` declare the proof? */
  readonly typesKnowProof: () => boolean
}

/**
 * The vectors both sides run come with `@dominevo/types`. Only a version older than the proof may be without them: from
 * the first one that declares it, a missing file fails the specs instead of skipping them.
 */
export function vectorsPath({ named, installed, typesKnowProof }: VectorSources): string | null {
  if (named !== undefined) {
    if (!existsSync(named)) throw new Error('HUB_PROOF_VECTORS names no file')
    return named
  }
  const file = installed(VECTORS)
  if (file === null && typesKnowProof()) throw new Error(`The installed types declare the proof of a hub, without ${VECTORS}`)
  return file
}

const load = createRequire(import.meta.url)

const systemSources: VectorSources = {
  named: process.env.HUB_PROOF_VECTORS,
  installed: (id) => {
    try {
      return load.resolve(id)
    } catch {
      return null
    }
  },
  typesKnowProof: () => {
    const client: unknown = load('@dominevo/types/client')
    return typeof client === 'object' && client !== null && 'HUB_PROOF_PATH' in client
  },
}

const VectorsSchema = z.object({
  publicKeys: z.record(z.string(), z.object({ publicKeySpki: z.string() })),
  proofs: z.array(
    z.object({
      name: z.string(),
      key: z.string(),
      asked: z.object({ origin: z.string(), nonce: z.string() }),
      answer: z.unknown(),
      verifies: z.boolean(),
      accept: z.boolean(),
    }),
  ).min(43),
  origins: z.object({ accepted: z.array(z.string()).min(1), refused: z.array(z.string()).min(1) }),
})

/** `null` only when the installed types are older than the proof. */
export function readHubProofVectors(): z.infer<typeof VectorsSchema> | null {
  const file = vectorsPath(systemSources)
  return file === null ? null : VectorsSchema.parse(JSON.parse(readFileSync(file, 'utf8')))
}
