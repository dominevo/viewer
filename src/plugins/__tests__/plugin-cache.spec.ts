import * as FileSystem from 'expo-file-system/legacy'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { resetTestFileSystem } from '../../testing/native-stubs/file-system.js'
import { cacheFileName, createFilePluginCache, keyOfCacheFile } from '../plugin-cache.js'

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

describe('the file cache', () => {
  const ROOT = 'file:///test/'
  const DIR = `${ROOT}plugins/`
  const KEY = 'hub|addon|n.js@1'
  beforeEach(resetTestFileSystem)
  afterEach(() => vi.restoreAllMocks())

  it('writes aside, then moves: the good name never holds half a bundle', async () => {
    const steps: string[] = []
    const write = FileSystem.writeAsStringAsync
    const move = FileSystem.moveAsync
    vi.spyOn(FileSystem, 'writeAsStringAsync').mockImplementation(async (uri, text) => { steps.push(`write ${uri.slice(DIR.length)}`); await write(uri, text) })
    vi.spyOn(FileSystem, 'moveAsync').mockImplementation(async (o) => { steps.push(`move ${o.from.slice(DIR.length)} > ${o.to.slice(DIR.length)}`); await move(o) })
    const cache = createFilePluginCache(ROOT)
    await cache.set(KEY, 'one')
    await cache.set(KEY, 'two')
    const name = cacheFileName(KEY)
    expect(steps.slice(0, 2)).toEqual([`write ${name}.part`, `move ${name}.part > ${name}`])
    expect(await cache.get(KEY)).toBe('two')
    expect(await cache.keys()).toEqual([KEY])
    expect(await FileSystem.readDirectoryAsync(DIR)).toEqual([name])
  })
  it('a copy takes another name without being written again', async () => {
    const cache = createFilePluginCache(ROOT)
    await cache.set(KEY, 'one')
    const write = vi.spyOn(FileSystem, 'writeAsStringAsync')
    await cache.move(KEY, 'hub|addon|app:n@1')
    expect(write).not.toHaveBeenCalled()
    expect(await cache.keys()).toEqual(['hub|addon|app:n@1'])
    expect(await cache.get('hub|addon|app:n@1')).toBe('one')
  })
  it('a write that fails leaves nothing behind, and the caller knows', async () => {
    vi.spyOn(FileSystem, 'moveAsync').mockRejectedValue(new Error('no space'))
    const cache = createFilePluginCache(ROOT)
    await expect(cache.set(KEY, 'one')).rejects.toThrow('no space')
    expect(await FileSystem.readDirectoryAsync(DIR)).toEqual([])
  })
  it('what a killed process left half written goes at the start, and is never a copy', async () => {
    await FileSystem.makeDirectoryAsync(DIR)
    await FileSystem.writeAsStringAsync(`${DIR}${cacheFileName(KEY)}.part`, 'hal')
    expect(await createFilePluginCache(ROOT).keys()).toEqual([])
    expect(await FileSystem.readDirectoryAsync(DIR)).toEqual([])
  })
})
