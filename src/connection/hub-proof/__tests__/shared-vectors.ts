import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { z } from 'zod'

/**
 * The vectors both sides run. They come with `@dominevo/types`; until the installed one has them, name the file in
 * `HUB_PROOF_VECTORS`, or these are reported as skipped.
 */
function vectorsPath(): string | null {
  const named = process.env.HUB_PROOF_VECTORS
  if (named !== undefined && existsSync(named)) return named
  try {
    return createRequire(import.meta.url).resolve('@dominevo/types/hub-proof-vectors.json')
  } catch {
    return null
  }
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

/** `null` when there is no file. */
export function readHubProofVectors(): z.infer<typeof VectorsSchema> | null {
  const file = vectorsPath()
  return file === null ? null : VectorsSchema.parse(JSON.parse(readFileSync(file, 'utf8')))
}
