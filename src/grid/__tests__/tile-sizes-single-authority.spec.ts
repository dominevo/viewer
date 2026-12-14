import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The Custom wall has ONE packer. The embed is a separate bundle and cannot
 * import `src/`, so its copy must be the same file — byte for byte. Copy one
 * over the other after editing; this fails the moment they differ.
 */
describe('tile-sizes: one authority for native and embed', () => {
  it('the embed copy is byte-identical to the native module', () => {
    const native = readFileSync(resolve(__dirname, '../tile-sizes.ts'), 'utf8')
    const embed = readFileSync(resolve(__dirname, '../../../embed/src/embed/tile-sizes.ts'), 'utf8')
    expect(embed).toBe(native)
  })
})
