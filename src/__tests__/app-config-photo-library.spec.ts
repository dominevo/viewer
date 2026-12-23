/**
 * Apple refuses a build whose linked libraries reference the photo library while the read text is missing
 * (ITMS-90683), and only after the upload has succeeded: 0.1.205 and 0.1.206 were lost that way (planning#1497).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const src = readFileSync(join(__dirname, '../..', 'app.config.ts'), 'utf8')

describe('app.config photo library texts', () => {
  it.each(['NSPhotoLibraryUsageDescription', 'NSPhotoLibraryAddUsageDescription'])('declares %s', (key) => {
    expect(src).toMatch(new RegExp(`^\\s*${key}: PHOTO_LIBRARY_`, 'm'))
  })
})
