/**
 * Is it the POSITION the hub calls malformed, or the report around it (planning#1317)?
 *
 * A hub that wants a field this app does not send, or that refuses the installation id or the time, answers every
 * report with the same "malformed" as one bad fix does. Taken for the fix, that would delete the whole trail one by
 * one. So a fix is deleted only after the hub took a report with the same envelope in the same run of the loop: one
 * with no positions at all, or another batch.
 *
 * A report WITHOUT positions says nothing about what a position must look like, so it is good for one deletion only:
 * were every position refused, one is lost per run instead of all of them.
 */
export type EnvelopeProof =
  /** Nothing is known in this run. */
  | 'none'
  /** A batch was refused: the next report carries no positions, to ask about the envelope alone. */
  | 'wanted'
  /** The hub took a report without positions. */
  | 'fix-free'
  /** The hub took a batch of positions sent the same way. */
  | 'with-fixes'
  /** `fix-free`, and one fix was deleted on it. */
  | 'spent'

export interface EnvelopeRecord {
  readonly get: () => EnvelopeProof
  readonly set: (proof: EnvelopeProof) => void
}

export function createEnvelopeRecord(): EnvelopeRecord {
  let proof: EnvelopeProof = 'none'
  return {
    get: () => proof,
    set: (next) => {
      proof = next
    },
  }
}

export function allowsDeletion(proof: EnvelopeProof): boolean {
  return proof === 'fix-free' || proof === 'with-fixes'
}
