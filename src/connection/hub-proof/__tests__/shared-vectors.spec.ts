import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { vectorsPath, type VectorSources } from './shared-vectors.js'

const sources = (over: Partial<VectorSources>): VectorSources =>
  ({ named: undefined, installed: () => null, typesKnowProof: () => false, ...over })

describe('where the shared vectors come from', () => {
  it('is the installed types', () => {
    expect(vectorsPath(sources({ installed: (id) => `/modules/${id}`, typesKnowProof: () => true })))
      .toBe('/modules/@dominevo/types/hub-proof-vectors.json')
  })

  it('may be nowhere only while the installed types are older than the proof', () => {
    expect(vectorsPath(sources({}))).toBeNull()
    expect(() => vectorsPath(sources({ typesKnowProof: () => true }))).toThrow('hub-proof-vectors.json')
  })

  it('is the file that was named, which must be there', () => {
    const here = fileURLToPath(import.meta.url)
    expect(vectorsPath(sources({ named: here }))).toBe(here)
    expect(() => vectorsPath(sources({ named: '/no/such/file' }))).toThrow('HUB_PROOF_VECTORS')
  })
})
