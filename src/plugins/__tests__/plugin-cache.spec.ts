import { describe, expect, it } from 'vitest'

import { cacheFileName, keyOfCacheFile } from '../plugin-cache.js'

describe('plugin cache file names', () => {
  it('round-trips any key, including ones with ~ and %', () => {
    for (const key of ['h|media|rn/native.js@1.0.0', 'a~b%c|x@1', 'h|m|a b.js@1+2']) {
      const name = cacheFileName(key)
      expect(name).not.toMatch(/[/|]/)
      expect(keyOfCacheFile(name)).toBe(key)
    }
  })
  it('two different keys never share a file', () => {
    expect(cacheFileName('a~b')).not.toBe(cacheFileName('a%7Eb'))
  })
  it('ignores a file this cache did not write', () => {
    expect(keyOfCacheFile('notes.txt')).toBeNull()
  })
})
